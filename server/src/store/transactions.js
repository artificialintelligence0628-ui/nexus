import { query } from "../db.js";
import { ApiError } from "../middleware/errorHandler.js";

export async function createPendingTransaction({ merchantId, mode, reference, amountMinor, customerEmail, customerReference, idempotencyKey }) {
  try {
    const { rows } = await query(
      `INSERT INTO transactions
         (merchant_id, mode, reference, amount_minor, customer_email, customer_reference, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING *`,
      [merchantId, mode, reference, amountMinor, customerEmail, customerReference || null, idempotencyKey || null]
    );
    if (rows[0]) return rows[0];

    // idempotency_key collided — this is a retried request, return the
    // existing transaction instead of creating a duplicate.
    const existing = await query(`SELECT * FROM transactions WHERE idempotency_key = $1`, [idempotencyKey]);
    return existing.rows[0];
  } catch (err) {
    // "reference" has its OWN unique constraint, separate from
    // idempotency_key — the ON CONFLICT clause above only covers the
    // latter. Without this catch, a merchant reusing a reference (their
    // own order ID, typoed idempotency key, etc.) would surface as a raw,
    // unhelpful Postgres error instead of a clear, actionable one.
    if (err.code === "23505" && err.constraint?.includes("reference")) {
      throw new ApiError(409, "DUPLICATE_REFERENCE", `A transaction with reference "${reference}" already exists. Use a different reference, or pass idempotencyKey if this is meant to be a retry.`);
    }
    throw err;
  }
}

export async function getTransactionByReference(reference) {
  const { rows } = await query(`SELECT * FROM transactions WHERE reference = $1`, [reference]);
  return rows[0] || null;
}

export async function getTransactionByProviderReference(providerReference) {
  const { rows } = await query(`SELECT * FROM transactions WHERE provider_reference = $1`, [providerReference]);
  return rows[0] || null;
}

export async function getTransactionById(id) {
  const { rows } = await query(`SELECT * FROM transactions WHERE id = $1`, [id]);
  return rows[0] || null;
}

// Applies a verified result to the ledger. Idempotent: re-applying the same
// terminal status is a no-op rather than double-processing.
export async function markTransactionResult(reference, { status, providerReference, channel, failureReason, providerRawStatus }) {
  const { rows } = await query(
    `UPDATE transactions SET
       status = $2,
       provider_reference = COALESCE($3, provider_reference),
       channel = COALESCE($4, channel),
       failure_reason = $5,
       provider_raw_status = $6,
       verified_at = CASE WHEN $2 IN ('success','failed','abandoned') THEN now() ELSE verified_at END,
       updated_at = now()
     WHERE reference = $1
     RETURNING *`,
    [reference, status, providerReference || null, channel || null, failureReason || null, providerRawStatus || null]
  );
  return rows[0];
}

export async function listTransactionsForMerchant(merchantId, { limit = 50, offset = 0, mode } = {}) {
  const params = [merchantId, limit, offset];
  let modeFilter = "";
  if (mode) {
    modeFilter = "AND t.mode = $4";
    params.push(mode);
  }
  // The EXISTS subquery flags whether this transaction already has an
  // active refund — the dashboard uses this to hide/relabel the Refund
  // button instead of showing one that will just 409 on click.
  const { rows } = await query(
    `SELECT t.*,
       EXISTS (
         SELECT 1 FROM refunds r WHERE r.transaction_id = t.id AND r.status IN ('pending', 'processed')
       ) AS has_active_refund
     FROM transactions t
     WHERE t.merchant_id = $1 ${modeFilter}
     ORDER BY t.created_at DESC LIMIT $2 OFFSET $3`,
    params
  );
  return rows;
}
