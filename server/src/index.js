import "./loadEnv.js"; // must run before anything that reads process.env
import { validateEnv } from "./utils/validateEnv.js";
validateEnv();

import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import rateLimit from "express-rate-limit";

import { errorHandler } from "./middleware/errorHandler.js";
import { startWebhookWorker } from "./jobs/webhookWorker.js";
import { pool } from "./db.js";

import healthRoutes from "./routes/health.js";
import authRoutes from "./routes/auth.js";
import merchantRoutes from "./routes/merchants.js";
import transactionRoutes from "./routes/transactions.js";
import refundRoutes from "./routes/refunds.js";
import payoutRoutes from "./routes/payouts.js";
import webhookRoutes from "./routes/webhooks.js";
import apiKeyRoutes from "./routes/apiKeys.js";
import metaRoutes from "./routes/meta.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

// Render (and most PaaS providers) put the app behind a reverse proxy.
// Without this, express-rate-limit sees every request as coming from the
// proxy's IP instead of the real client, making IP-based limits useless —
// and req.secure / req.ip would be wrong too.
app.set("trust proxy", 1);

app.use(helmet());
app.use(compression());

// In production, only allow the app's own origin (and anything explicitly
// listed in ALLOWED_ORIGINS) to call the API with credentials. In
// development, stay permissive so debugging isn't a CORS fight before
// you've even set anything up.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(cors({
  origin: process.env.NODE_ENV === "production"
    ? (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin) || origin === process.env.APP_BASE_URL) {
          return callback(null, true);
        }
        callback(new Error("Not allowed by CORS"));
      }
    : true,
}));

// The Paystack webhook route needs the RAW request body to verify the
// HMAC signature — this must be registered BEFORE express.json() and
// scoped to exactly that path, or signature verification will fail.
app.use("/api/webhooks/paystack", express.raw({ type: "application/json" }));

app.use(express.json({ limit: "1mb" }));

// Rate-limit the public integration API (initialize/verify) — this is the
// surface a merchant's own backend calls, and the one most exposed to
// misbehaving client code or retries.
const publicApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 100,
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/transactions/initialize", publicApiLimiter);
app.use("/api/transactions/verify", publicApiLimiter);

// Tighter limit on auth endpoints specifically — these are the ones a
// brute-force or credential-stuffing attempt would actually hit
// (login, registration spam, password-reset-request spam).
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: "TOO_MANY_REQUESTS", message: "Too many attempts. Try again later." } },
});
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api/auth/request-password-reset", authLimiter);

app.use("/api/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/merchants", merchantRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/refunds", refundRoutes);
app.use("/api/payouts", payoutRoutes);
app.use("/api/webhooks", webhookRoutes);
app.use("/api/api-keys", apiKeyRoutes);
app.use("/api/meta", metaRoutes);

// ── Serve the built React frontend in production (single Render service) ─
if (process.env.NODE_ENV === "production") {
  const clientDist = path.join(__dirname, "../../client/dist");
  app.use(express.static(clientDist));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api/")) return next();
    res.sendFile(path.join(clientDist, "index.html"));
  });
}

app.use(errorHandler);

const PORT = process.env.PORT || 4000;
const server = app.listen(PORT, () => {
  console.log(`[nexus] server listening on :${PORT} (${process.env.NODE_ENV || "development"})`);
  startWebhookWorker();
});

// Don't let an unhandled promise rejection or a stray exception take the
// process down silently (or worse, leave it hung in a broken state) —
// log it clearly and exit so the platform (Render, PM2, etc.) restarts it
// cleanly, rather than serving requests from a corrupted process.
process.on("unhandledRejection", (reason) => {
  console.error("[fatal] Unhandled promise rejection:", reason);
  process.exit(1);
});
process.on("uncaughtException", (err) => {
  console.error("[fatal] Uncaught exception:", err);
  process.exit(1);
});

// Graceful shutdown: stop accepting new connections, let in-flight requests
// finish, close the DB pool cleanly — avoids dropped requests and Postgres
// connection warnings on every deploy/restart.
function shutdown(signal) {
  console.log(`[nexus] received ${signal}, shutting down gracefully…`);
  server.close(async () => {
    await pool.end().catch(() => {});
    console.log("[nexus] shutdown complete");
    process.exit(0);
  });
  // Don't hang forever if something's stuck.
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
