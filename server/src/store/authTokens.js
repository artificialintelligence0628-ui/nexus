import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { query } from "../db.js";

const TOKEN_TTL_MINUTES = { password_reset: 30, email_verification: 60 * 24 };

// Generates a raw token, stores only its bcrypt hash, and returns the raw
// value — the raw token exists ONLY in the email we send; if our database
// were ever read by someone else, they'd have hashes, not usable tokens.
export async function createAuthToken(userId, purpose) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = await bcrypt.hash(rawToken, 10);
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MINUTES[purpose] * 60 * 1000);

  await query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES ($1, $2, $3, $4)`,
    [userId, purpose, tokenHash, expiresAt]
  );
  return rawToken;
}

// Finds the matching, unused, unexpired token for this purpose and marks it
// used in the same call — a token is single-use by design (password reset
// links being replayable is a real-world attack vector).
export async function consumeAuthToken(userId, purpose, rawToken) {
  const { rows } = await query(
    `SELECT * FROM auth_tokens WHERE user_id = $1 AND purpose = $2 AND used_at IS NULL AND expires_at > now()`,
    [userId, purpose]
  );
  for (const row of rows) {
    if (await bcrypt.compare(rawToken, row.token_hash)) {
      await query(`UPDATE auth_tokens SET used_at = now() WHERE id = $1`, [row.id]);
      return true;
    }
  }
  return false;
}
