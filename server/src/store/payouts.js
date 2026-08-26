import { query } from "../db.js";

export async function createPayout({ merchantId, amountMinor, destinationType, destinationLabel, scheduledFor, createdByUserId, notes, reference }) {
  const { rows } = await query(
    `INSERT INTO payouts (merchant_id, amount_minor, destination_type, destination_label, scheduled_for, created_by_user_id, notes, reference)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [merchantId, amountMinor, destinationType, destinationLabel, scheduledFor || null, createdByUserId || null, notes || null, reference]
  );
  return rows[0];
}

export async function getPayoutById(id) {
  const { rows } = await query(`SELECT * FROM payouts WHERE id = $1`, [id]);
  return rows[0] || null;
}

// Atomically moves a payout from 'scheduled' to 'processing' — this is the
// actual protection against double-disbursement. A plain
// "read status, check it, then update" sequence has a race window (and a
// real Paystack Transfer API call sits inside that window here, making it
// wide), so two concurrent "Pay now" clicks could otherwise both pass the
// check and both call Paystack. This UPDATE...WHERE only ever succeeds for
// ONE of two concurrent callers — the other gets zero rows back and knows
// someone else already claimed it.
export async function claimPayoutForDisbursement(id) {
  const { rows } = await query(
    `UPDATE payouts SET status = 'processing' WHERE id = $1 AND status = 'scheduled' RETURNING *`,
    [id]
  );
  return rows[0] || null;
}

export async function getPayoutByTransferCode(transferCode) {
  const { rows } = await query(`SELECT * FROM payouts WHERE provider_transfer_code = $1`, [transferCode]);
  return rows[0] || null;
}

export async function updatePayoutStatus(id, { status, notes }) {
  const { rows } = await query(
    `UPDATE payouts SET status = $2, notes = COALESCE($3, notes),
       paid_at = CASE WHEN $2 = 'paid' THEN now() ELSE paid_at END
     WHERE id = $1 RETURNING *`,
    [id, status, notes || null]
  );
  return rows[0];
}

// Called right after we ask Paystack to move the money. otpRequired tells
// the admin UI whether to show the "enter OTP" step before we can consider
// this done.
export async function markPayoutInitiated(id, { transferCode, otpRequired, status }) {
  const { rows } = await query(
    `UPDATE payouts SET provider_transfer_code = $2, otp_required = $3, status = $4
     WHERE id = $1 RETURNING *`,
    [id, transferCode, otpRequired, status]
  );
  return rows[0];
}

export async function listPayoutsForMerchant(merchantId) {
  const { rows } = await query(
    `SELECT * FROM payouts WHERE merchant_id = $1 ORDER BY created_at DESC`,
    [merchantId]
  );
  return rows;
}

// Available balance = successful live charges minus processed refunds minus paid/processing payouts.
// This is a simple MVP calculation done in the DB; revisit once volume grows.
export async function getMerchantBalanceMinor(merchantId) {
  const { rows } = await query(
    `SELECT
       COALESCE((SELECT SUM(amount_minor) FROM transactions WHERE merchant_id = $1 AND status = 'success' AND mode = 'live'), 0)
       - COALESCE((SELECT SUM(amount_minor) FROM refunds WHERE merchant_id = $1 AND status = 'processed'), 0)
       - COALESCE((SELECT SUM(amount_minor) FROM payouts WHERE merchant_id = $1 AND status IN ('paid','processing')), 0)
       AS balance_minor`,
    [merchantId]
  );
  return Number(rows[0].balance_minor);
}
