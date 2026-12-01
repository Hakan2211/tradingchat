import "dotenv/config";
import { createRequestHandler } from "@react-router/express";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import compression from "compression";
import morgan from "morgan";
import http from "node:http";
import { Server } from "socket.io";
import rateLimit from "express-rate-limit";
import { type ServerBuild } from "react-router";
import { prisma } from "app/utils/db.server";
import { liveSessions } from "app/utils/live-session.server";
import { startNewsIngestion } from "app/utils/news/ingest.server";
import { startNewsRetention } from "app/utils/news/retention.server";
import { startMarketCapRefresh } from "app/utils/news/market-cap.server";
import { startNewsDesk } from "app/utils/news/desk.server";
import { recordAlerts } from "app/utils/news/alerts.server";
import { userHasNewsAccess } from "app/utils/news.server";
import { RoomServiceClient } from "livekit-server-sdk";
import { UserStatus } from "@prisma/client";

const MODE = process.env.NODE_ENV;
const IS_PROD = MODE === "production";

const viteDevServer = IS_PROD
  ? undefined
  : await import("vite").then((vite) =>
      vite.createServer({
        server: { middlewareMode: true },
        // THIS IS THE CRITICAL FIX for the browser not loading
        appType: "custom",
      })
    );

const app = express();
const httpServer = http.createServer(app);

app.get("/healthz", (req, res) => {
  res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
});

// Debug endpoint to check environment and startup status
app.get("/debug", (req, res) => {
  try {
    const envStatus = {
      NODE_ENV: process.env.NODE_ENV,
      hasStripeKey: !!process.env.STRIPE_SECRET_KEY,
      hasStripePublishable: !!process.env.STRIPE_PUBLISHABLE_KEY,
      hasStripeWebhook: !!process.env.STRIPE_WEBHOOK_SECRET,
      hasPolarToken: !!process.env.POLAR_ACCESS_TOKEN,
      hasPolarWebhook: !!process.env.POLAR_WEBHOOK_SECRET,
      hasDatabaseUrl: !!process.env.DATABASE_URL,
      hasHoneypot: !!process.env.HONEYPOT_SECRET,
      hasCsrfSecret: !!process.env.CSRF_SESSION_SECRET,
    };

    res.status(200).json({
      status: "Environment Check",
      env: envStatus,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    res.status(500).json({
      status: "error",
      error: error instanceof Error ? error.message : String(error),
      timestamp: new Date().toISOString(),
    });
  }
});
const onlineUsers = new Map<string, Set<string>>();

const io = new Server(httpServer, {
  cors: { origin: "*", methods: ["GET", "POST"] },
});

io.on("connection", (socket) => {
  console.log("✅ User connected:", socket.id);
  const userId = socket.handshake.auth.userId as string | undefined;

  socket.on("client.ready.get_users", async () => {
    console.log(`Server: Received request for user list from ${socket.id}`);

    try {
      // This is the same logic as before, but now it only runs when requested.
      const onlineUserIds = Array.from(onlineUsers.keys());
      const userStatuses = await prisma.user.findMany({
        where: { id: { in: onlineUserIds } },
        select: { id: true, status: true },
      });
      const statusesMap = new Map<string, UserStatus>();
      userStatuses.forEach((u) => statusesMap.set(u.id, u.status));

      // Emit back to the specific client that asked for it.
      socket.emit("online.users", {
        userIds: onlineUserIds,
        statuses: Object.fromEntries(statusesMap),
      });

      console.log(
        `Server: Sent user list to ${socket.id} (${onlineUserIds.length} users)`
      );
    } catch (error) {
      console.error(`Server: Error sending user list to ${socket.id}:`, error);
      // Send an empty response to prevent client from hanging
      socket.emit("online.users", {
        userIds: [],
        statuses: {},
      });
    }
  });

  socket.on("joinRoom", (roomId: string) => {
    socket.join(roomId);
    console.log(`Socket ${socket.id} joined room ${roomId}`);
  });

  socket.on("leaveRoom", (roomId: string) => {
    socket.leave(roomId);
    console.log(`Socket ${socket.id} left room ${roomId}`);
  });

  socket.on("disconnect", () => {
    console.log("❌ User disconnected:", socket.id);
    if (userId) {
      const userSockets = onlineUsers.get(userId);
      if (userSockets) {
        userSockets.delete(socket.id);
        // If the user has no more active connections, they are "offline"
        if (userSockets.size === 0) {
          onlineUsers.delete(userId);
          // Broadcast that this user is now offline
          io.emit("user.offline", { userId });
          console.log(`User ${userId} went offline.`);
        }
      }
    }
  });
  if (userId) {
    (async () => {
      socket.join(`user:${userId}`);

      // News is subscriber-gated, so entitlement is resolved ONCE here rather
      // than filtered per item on every emit. Everyone in the room gets every
      // item and the client applies the user's own filters — which keeps the
      // server dumb and lets a filter change apply instantly.
      try {
        if (await userHasNewsAccess(userId)) socket.join("news");
      } catch (error) {
        // A failed entitlement check must not break presence below.
        console.warn("Could not resolve news access for", userId, error);
      }
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { status: true },
      });

      if (!onlineUsers.has(userId)) {
        onlineUsers.set(userId, new Set());
        if (user) {
          io.emit("user.online", { userId, status: user.status });
          console.log(`User ${userId} came online.`);
        }
      }
      onlineUsers.get(userId)?.add(socket.id);
    })();
  }
});

// --- Live session reconciliation sweep -------------------------------------
// Live sessions live in an in-memory map (app/utils/live-session.server.ts).
// If a broadcaster's tab dies without clicking "End Session", the map entry
// goes stale. Every 45s we check LiveKit for the broadcaster's presence and
// end the session after two consecutive misses (~90-135s).
if (process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY) {
  const roomService = new RoomServiceClient(
    process.env.LIVEKIT_URL.replace(/^ws/, "http"),
    process.env.LIVEKIT_API_KEY,
    process.env.LIVEKIT_API_SECRET
  );
  setInterval(async () => {
    for (const [roomId, session] of liveSessions) {
      // Grace period so a broadcaster who just started has time to connect.
      if (Date.now() - session.startedAt < 90_000) continue;
      try {
        const participants = await roomService
          .listParticipants(roomId)
          .catch(() => []);
        const broadcasterPresent = participants.some(
          (p) => p.identity === session.broadcasterId
        );
        session.missedSweeps = broadcasterPresent
          ? 0
          : session.missedSweeps + 1;
        if (session.missedSweeps >= 2) {
          liveSessions.delete(roomId);
          await roomService.deleteRoom(roomId).catch(() => {});
          io.emit("room.live.ended", { roomId });
          console.log(
            `Live session in room ${roomId} ended by sweep (broadcaster gone).`
          );
        }
      } catch {
        // Never let the sweep crash the server.
      }
    }
  }, 45_000);
}

// --- News ingestion --------------------------------------------------------
// Same shape as the sweep above: a background loop in the single long-lived
// Node process. Env-flagged and default OFF — local dev must not poll the SEC
// continuously, and only ONE process may ever poll (two would double-write;
// the @@unique([feedKey, externalId]) constraint makes that safe rather than
// corrupting, but it is still wasted requests against a rate-limited source).
if (process.env.NEWS_INGEST_ENABLED === "true") {
  // The News Desk: posts the few stories that matter into chat. Off unless
  // NEWS_DESK_MODE=shadow|live; shadow only records what it WOULD post. See
  // app/utils/news/desk.server.ts.
  const considerForDesk = startNewsDesk(io);

  startNewsIngestion((items) => {
    // One event per item, keyed by id on the client. A halt that gains its
    // resumption time re-emits under the SAME id, so the client replaces the
    // row rather than showing the halt twice.
    for (const item of items) io.to("news").emit("news.item", item);

    // Never allowed to throw into the poller: the desk is a bystander.
    try {
      considerForDesk(items);
    } catch (error) {
      console.warn("[news-desk] consider failed:", error);
    }

    // Watch rules are matched HERE, not in the browser. A rule evaluated only
    // by an open tab cannot fire for the member who had no tab open at 07:15,
    // and two tabs each matched the same item. Persisting the fire fixes both
    // and leaves an unread history behind. See app/utils/news/alerts.server.ts.
    //
    // Fire-and-forget with its own catch: the broadcast contract is
    // synchronous, and a failed alert must cost a late ping, never a lost row
    // or a stalled poll cycle.
    void recordAlerts(items)
      .then((fired) => {
        // Per-user room, the same one the DM toasts use. Only the alerts this
        // call actually created are emitted, so a re-scored row that already
        // pinged cannot ping again.
        for (const alert of fired) {
          io.to(`user:${alert.userId}`).emit("news.alert", alert);
        }
      })
      .catch((error) => {
        console.warn("[news] alert fan-out failed (items are stored):", error);
      });
  });

  // Nightly retention, behind the same flag for the same two reasons: a process
  // that is not ingesting is not accumulating, and the flag is what keeps this
  // single-instance. Configure with NEWS_RETENTION_DAYS (default 90, `off` to
  // disable). See app/utils/news/retention.server.ts.
  startNewsRetention();

  // Daily market caps for the Small caps / Large caps split: 06:00 ET, plus
  // once at boot when they are stale. One free screener request a day. See
  // app/utils/news/market-cap.server.ts.
  startMarketCapRefresh();
}

// Standard middleware
app.use(compression());
app.disable("x-powered-by");
app.use(morgan("tiny"));

// Vite middleware is the key to serving the app in development
if (viteDevServer) {
  app.use(viteDevServer.middlewares);
} else {
  // Production static asset serving
  app.use(
    "/assets",
    express.static("build/client/assets", { immutable: true, maxAge: "1y" })
  );
  app.use(express.static("build/client", { maxAge: "1h" }));
}

// Your Rate Limiting logic remains the same
const limitMultiple = process.env.TESTING ? 10_000 : 1;
const rateLimitDefault = {
  windowMs: 60 * 1000,
  limit: 1000 * limitMultiple,
  standardHeaders: true,
  legacyHeaders: false,
};
const strongestRateLimit = rateLimit({
  ...rateLimitDefault,
  limit: 10 * limitMultiple,
});
const strongRateLimit = rateLimit({
  ...rateLimitDefault,
  limit: 100 * limitMultiple,
});
const generalRateLimit = rateLimit(rateLimitDefault);

app.use((req, res, next) => {
  const strongPaths = ["/register"];
  if (req.method !== "GET" && req.method !== "HEAD") {
    if (strongPaths.some((path) => req.path.includes(path))) {
      return strongestRateLimit(req, res, next);
    }
    return strongRateLimit(req, res, next);
  }
  return generalRateLimit(req, res, next);
});

// A resilient build loader function like the Epic Stack's
async function getBuild() {
  try {
    const build = viteDevServer
      ? await viteDevServer.ssrLoadModule("virtual:react-router/server-build")
      : // @ts-expect-error - this will exist in production
        await import("../build/server/index.js");
    return build as ServerBuild;
  } catch (error) {
    console.error("Failed to load server build:", error);
    // In dev, Vite will show an error overlay, so we can throw
    if (!IS_PROD) throw error;
    // In prod, we should not crash the server
    return undefined;
  }
}

// The final request handler, using the correct Express 5 regex wildcard
const handler = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const build = await getBuild();
    if (!build) {
      // If the build fails in prod, send a 500
      res.status(500).send("Server Error");
      return;
    }
    const handler = createRequestHandler({
      build,
      getLoadContext: () => ({ io: io }),
    });
    await handler(req, res, next);
  } catch (error) {
    next(error);
  }
};

app.all(/(.*)/, handler);

const PORT = process.env.PORT || 3000;

httpServer.listen(PORT, () => {
  console.log(`🚀 Express server listening on http://localhost:${PORT}`);
});

// Graceful shutdown
process.on("SIGTERM", () => {
  console.log("SIGTERM received, shutting down gracefully");
  httpServer.close(() => {
    console.log("HTTP server closed");
    process.exit(0);
  });
});

process.on("SIGINT", () => {
  console.log("SIGINT received, shutting down gracefully");
  httpServer.close(() => {
    console.log("HTTP server closed");
    process.exit(0);
  });
});

// Handle unhandled promise rejections
process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Rejection at:", promise, "reason:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
  process.exit(1);
});

//test
