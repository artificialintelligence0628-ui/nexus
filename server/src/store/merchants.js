import { query } from "../db.js";

export async function createMerchant({ businessName, businessType, contactEmail, contactPhone, ownerFullName }) {
  const { rows } = await query(
    `INSERT INTO merchants (business_name, business_type, contact_email, contact_phone, owner_full_name)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [businessName, businessType, contactEmail, contactPhone, ownerFullName]
  );
  return rows[0];
}

export async function getMerchantById(id) {
  const { rows } = await query(`SELECT * FROM merchants WHERE id = $1`, [id]);
  return rows[0] || null;
}

export async function updateMerchantKyc(id, fields) {
  const { rows } = await query(
    `UPDATE merchants SET
       settlement_bank_name = COALESCE($2, settlement_bank_name),
       settlement_account_number = COALESCE($3, settlement_account_number),
       settlement_account_name = COALESCE($4, settlement_account_name),
       settlement_momo_provider = COALESCE($5, settlement_momo_provider),
       settlement_momo_number = COALESCE($6, settlement_momo_number),
       settlement_bank_code = COALESCE($7, settlement_bank_code),
       settlement_momo_bank_code = COALESCE($8, settlement_momo_bank_code),
       agreement_accepted_at = COALESCE($9, agreement_accepted_at),
       updated_at = now()
     WHERE id = $1 RETURNING *`,
    [
      id,
      fields.settlementBankName,
      fields.settlementAccountNumber,
      fields.settlementAccountName,
      fields.settlementMomoProvider,
      fields.settlementMomoNumber,
      fields.settlementBankCode,
      fields.settlementMomoBankCode,
      fields.agreementAccepted ? new Date() : null,
    ]
  );
  return rows[0];
}

// Whenever settlement details change, the old Paystack recipient no longer
// matches — clear it so disbursePayout() knows to re-create one.
export async function clearPaystackRecipient(id) {
  await query(`UPDATE merchants SET paystack_recipient_code = NULL WHERE id = $1`, [id]);
}

export async function setPaystackRecipientCode(id, recipientCode) {
  const { rows } = await query(
    `UPDATE merchants SET paystack_recipient_code = $2, updated_at = now() WHERE id = $1 RETURNING *`,
    [id, recipientCode]
  );
  return rows[0];
}

export async function setMerchantReviewStatus(id, { status, statusNote, isLiveEnabled }) {
  const { rows } = await query(
    `UPDATE merchants SET status = $2, status_note = $3, is_live_enabled = COALESCE($4, is_live_enabled), updated_at = now()
     WHERE id = $1 RETURNING *`,
    [id, status, statusNote || null, isLiveEnabled]
  );
  return rows[0];
}

export async function listMerchantsForReview() {
  const { rows } = await query(
    `SELECT * FROM merchants WHERE status = 'pending_review' ORDER BY created_at ASC`
  );
  return rows;
}

export async function addKycDocument(merchantId, docType, fileUrl) {
  const { rows } = await query(
    `INSERT INTO kyc_documents (merchant_id, doc_type, file_url) VALUES ($1, $2, $3) RETURNING *`,
    [merchantId, docType, fileUrl]
  );
  return rows[0];
}

export async function getKycDocuments(merchantId) {
  const { rows } = await query(
    `SELECT * FROM kyc_documents WHERE merchant_id = $1 ORDER BY uploaded_at DESC`,
    [merchantId]
  );
  return rows;
}

// Admin-facing: every merchant regardless of status, for a searchable
// directory (not just the pending queue).
export async function listAllMerchants({ status } = {}) {
  const params = [];
  let where = "";
  if (status) {
    where = "WHERE status = $1";
    params.push(status);
  }
  const { rows } = await query(
    `SELECT * FROM merchants ${where} ORDER BY created_at DESC`,
    params
  );
  return rows;
}
