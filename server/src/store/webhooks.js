import crypto from "node:crypto";
import { query } from "../db.js";

export async function logProviderEvent({ provider = "paystack", eventType, signatureValid, rawPayload }) {
  const { rows } = await query(
    `INSERT INTO provider_events (provider, event_type, signature_valid, raw_payload)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [provider, eventType, signatureValid, rawPayload]
  );
  return rows[0];
}

export async function markProviderEventProcessed(id, error) {
  await query(
    `UPDATE provider_events SET processed_at = now(), processing_error = $2 WHERE id = $1`,
    [id, error || null]
  );
}

export async function createWebhookEndpoint(merchantId, url) {
  const secret = crypto.randomBytes(32).toString("hex");
  const { rows } = await query(
    `INSERT INTO webhook_endpoints (merchant_id, url, secret) VALUES ($1, $2, $3) RETURNING *`,
    [merchantId, url, secret]
  );
  return rows[0];
}

export async function getActiveWebhookEndpoints(merchantId) {
  const { rows } = await query(
    `SELECT * FROM webhook_endpoints WHERE merchant_id = $1 AND is_active = TRUE`,
    [merchantId]
  );
  return rows;
}

export async function enqueueWebhookDelivery({ webhookEndpointId, transactionId, eventType, payload }) {
  const { rows } = await query(
    `INSERT INTO webhook_deliveries (webhook_endpoint_id, transaction_id, event_type, payload, next_attempt_at)
     VALUES ($1, $2, $3, $4, now()) RETURNING *`,
    [webhookEndpointId, transactionId, eventType, payload]
  );
  return rows[0];
}

export async function getDueDeliveries(limit = 20) {
  const { rows } = await query(
    `SELECT wd.*, we.url, we.secret FROM webhook_deliveries wd
     JOIN webhook_endpoints we ON we.id = wd.webhook_endpoint_id
     WHERE wd.status IN ('pending','failed') AND wd.next_attempt_at <= now() AND wd.attempt_count < 8
     ORDER BY wd.next_attempt_at ASC LIMIT $1`,
    [limit]
  );
  return rows;
}

// Exponential backoff: 1m, 5m, 15m, 1h, 3h, 6h, 12h, then exhausted.
const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 360, 720];

export async function recordDeliveryAttempt(id, { success, responseStatus, responseBody }) {
  const current = await query(`SELECT attempt_count FROM webhook_deliveries WHERE id = $1`, [id]);
  const attemptCount = (current.rows[0]?.attempt_count || 0) + 1;

  if (success) {
    await query(
      `UPDATE webhook_deliveries SET status = 'delivered', attempt_count = $2,
         last_attempted_at = now(), response_status = $3, response_body = $4
       WHERE id = $1`,
      [id, attemptCount, responseStatus, responseBody]
    );
    return;
  }

  const exhausted = attemptCount >= BACKOFF_MINUTES.length + 1;
  const nextDelay = BACKOFF_MINUTES[Math.min(attemptCount - 1, BACKOFF_MINUTES.length - 1)];

  await query(
    `UPDATE webhook_deliveries SET
       status = $2, attempt_count = $3, last_attempted_at = now(),
       next_attempt_at = now() + ($4 || ' minutes')::interval,
       response_status = $5, response_body = $6
     WHERE id = $1`,
    [id, exhausted ? "exhausted" : "failed", attemptCount, nextDelay, responseStatus, responseBody]
  );
}

export async function replayDelivery(id) {
  const { rows } = await query(
    `UPDATE webhook_deliveries SET status = 'pending', next_attempt_at = now(), attempt_count = 0
     WHERE id = $1 RETURNING *`,
    [id]
  );
  return rows[0];
}

export async function listDeliveriesForMerchant(merchantId, limit = 100) {
  const { rows } = await query(
    `SELECT wd.* FROM webhook_deliveries wd
     JOIN webhook_endpoints we ON we.id = wd.webhook_endpoint_id
     WHERE we.merchant_id = $1 ORDER BY wd.created_at DESC LIMIT $2`,
    [merchantId, limit]
  );
  return rows;
}

export function signPayload(secret, payload) {
  return crypto.createHmac("sha512", secret).update(JSON.stringify(payload)).digest("hex");
}
