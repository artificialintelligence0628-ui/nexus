import { ApiError } from "../../src/middleware/errorHandler.js";

// Mirrors the real behavior of store/transactions.js closely enough to
// exercise the actual business logic in routes/transactions.js (idempotency,
// status transitions) without needing a real Postgres instance.

let counter = 0;

export function createFakeTransactionsStore(seed = []) {
  const byReference = new Map();
  const byIdempotencyKey = new Map();

  for (const row of seed) byReference.set(row.reference, row);

  return {
    async createPendingTransaction({ merchantId, mode, reference, amountMinor, customerEmail, customerReference, idempotencyKey }) {
      if (idempotencyKey && byIdempotencyKey.has(idempotencyKey)) {
        // Mirrors "ON CONFLICT (idempotency_key) DO NOTHING" + re-select —
        // a retried request with the same key returns the ORIGINAL record,
        // never creates a second one.
        return byIdempotencyKey.get(idempotencyKey);
      }
      // Mirrors the real store's UNIQUE constraint on "reference" — a
      // duplicate reference with NO idempotency key match is a genuine
      // conflict, not a retry, and must surface as a clear error.
      if (byReference.has(reference)) {
        throw new ApiError(409, "DUPLICATE_REFERENCE", `A transaction with reference "${reference}" already exists. Use a different reference, or pass idempotencyKey if this is meant to be a retry.`);
      }
      const record = {
        id: `txn_${++counter}`,
        merchant_id: merchantId,
        mode,
        reference,
        provider: "paystack",
        provider_reference: null,
        amount_minor: amountMinor,
        currency: "GHS",
        status: "pending",
        channel: null,
        customer_email: customerEmail,
        customer_reference: customerReference || null,
        failure_reason: null,
        provider_raw_status: null,
        idempotency_key: idempotencyKey || null,
        verified_at: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      byReference.set(reference, record);
      if (idempotencyKey) byIdempotencyKey.set(idempotencyKey, record);
      return record;
    },

    async getTransactionByReference(reference) {
      return byReference.get(reference) || null;
    },

    async getTransactionByProviderReference(providerReference) {
      for (const row of byReference.values()) {
        if (row.provider_reference === providerReference) return row;
      }
      return null;
    },

    async getTransactionById(id) {
      for (const row of byReference.values()) {
        if (row.id === id) return row;
      }
      return null;
    },

    async markTransactionResult(reference, { status, providerReference, channel, failureReason, providerRawStatus }) {
      const record = byReference.get(reference);
      if (!record) return undefined;
      record.status = status;
      if (providerReference) record.provider_reference = providerReference;
      if (channel) record.channel = channel;
      record.failure_reason = failureReason || null;
      record.provider_raw_status = providerRawStatus || null;
      if (["success", "failed", "abandoned"].includes(status)) record.verified_at = new Date().toISOString();
      record.updated_at = new Date().toISOString();
      return record;
    },

    async listTransactionsForMerchant(merchantId, { limit = 50, offset = 0, mode } = {}) {
      let rows = [...byReference.values()].filter((r) => r.merchant_id === merchantId);
      if (mode) rows = rows.filter((r) => r.mode === mode);
      return rows.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(offset, offset + limit);
    },

    // Test-only accessor, not part of the real store's interface.
    _all() {
      return [...byReference.values()];
    },
  };
}
