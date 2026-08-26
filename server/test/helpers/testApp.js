import express from "express";
import { errorHandler } from "../../src/middleware/errorHandler.js";

// Mounts a router the same way index.js does (JSON body parsing + the real
// error handler, so a thrown ApiError produces the exact same response
// shape a real client would see), but WITHOUT the DB/webhook-worker
// startup — tests inject fakes for whatever the router imports instead.
export function buildTestApp(router, mountPath = "/") {
  const app = express();
  app.use(express.json());
  app.use(mountPath, router);
  app.use(errorHandler);
  return app;
}

// For routes that need express.raw() (the Paystack webhook receiver).
export function buildRawTestApp(router, mountPath = "/") {
  const app = express();
  app.use(mountPath, express.raw({ type: "application/json" }));
  app.use(mountPath, router);
  app.use(errorHandler);
  return app;
}
