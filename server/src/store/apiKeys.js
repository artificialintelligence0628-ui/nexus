import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { query } from "../db.js";

// Generates a full key like nx_test_9f2a...  Only the bcrypt hash is stored;
// the full secret is shown to the merchant exactly once, at creation time.
export async function generateApiKey(merchantId, mode) {
  const raw = crypto.randomBytes(24).toString("hex");
  const fullKey = `nx_${mode}_${raw}`;
  const keyPrefix = fullKey.slice(0, 12);
  const keyHash = await bcrypt.hash(fullKey, 10);

  const { rows } = await query(
    `INSERT INTO api_keys (merchant_id, mode, key_prefix, key_hash) VALUES ($1, $2, $3, $4) RETURNING *`,
    [merchantId, mode, keyPrefix, keyHash]
  );
  return { record: rows[0], fullKey };
}

export async function listApiKeysForMerchant(merchantId) {
  const { rows } = await query(
    `SELECT id, mode, key_prefix, is_active, last_used_at, created_at, revoked_at
     FROM api_keys WHERE merchant_id = $1 ORDER BY created_at DESC`,
    [merchantId]
  );
  return rows;
}

export async function revokeApiKey(id, merchantId) {
  const { rows } = await query(
    `UPDATE api_keys SET is_active = FALSE, revoked_at = now()
     WHERE id = $1 AND merchant_id = $2 RETURNING *`,
    [id, merchantId]
  );
  return rows[0];
}

// Used by the public payment-initialization API (merchant-authenticated via
// their own API key, distinct from the dashboard JWT auth).
export async function findMerchantByApiKey(fullKey) {
  const prefix = fullKey.slice(0, 12);
  const { rows } = await query(
    `SELECT * FROM api_keys WHERE key_prefix = $1 AND is_active = TRUE`,
    [prefix]
  );
  for (const row of rows) {
    if (await bcrypt.compare(fullKey, row.key_hash)) {
      await query(`UPDATE api_keys SET last_used_at = now() WHERE id = $1`, [row.id]);
      return row;
    }
  }
  return null;
}
