import { query } from "../db.js";
import { ApiError } from "../middleware/errorHandler.js";

export async function createRefund({ transactionId, merchantId, amountMinor, reason, initiatedByUserId }) {
  try {
    const { rows } = await query(
      `INSERT INTO refunds (transaction_id, merchant_id, amount_minor, reason, initiated_by_user_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [transactionId, merchantId, amountMinor, reason || null, initiatedByUserId]
    );
    return rows[0];
  } catch (err) {
    // Backstop against double-refunding a transaction — the real
    // protection is the partial unique index on refunds(transaction_id),
    // which is race-safe in a way an application-level check alone isn't.
    // This just turns that DB-level rejection into a clear error instead
    // of a raw Postgres constraint violation.
    if (err.code === "23505" && err.constraint === "idx_one_active_refund_per_txn") {
      throw new ApiError(409, "ALREADY_REFUNDED", "This transaction already has a refund in progress or completed.");
    }
    throw err;
  }
}

export async function getActiveRefundForTransaction(transactionId) {
  const { rows } = await query(
    `SELECT * FROM refunds WHERE transaction_id = $1 AND status IN ('pending', 'processed') LIMIT 1`,
    [transactionId]
  );
  return rows[0] || null;
}

export async function markRefundResult(id, { status, providerRefundId }) {
  const { rows } = await query(
    `UPDATE refunds SET status = $2, provider_refund_id = COALESCE($3, provider_refund_id),
       processed_at = CASE WHEN $2 = 'processed' THEN now() ELSE processed_at END
     WHERE id = $1 RETURNING *`,
    [id, status, providerRefundId || null]
  );
  return rows[0];
}

export async function listRefundsForMerchant(merchantId) {
  const { rows } = await query(
    `SELECT * FROM refunds WHERE merchant_id = $1 ORDER BY created_at DESC`,
    [merchantId]
  );
  return rows;
}
