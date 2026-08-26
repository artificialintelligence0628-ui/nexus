import { ApiError } from "../../src/middleware/errorHandler.js";

export function createFakeRefundsStore() {
  const refunds = [];
  return {
    async createRefund({ transactionId, merchantId, amountMinor, reason, initiatedByUserId }) {
      // Mirrors the real store's partial unique index — only one
      // pending/processed refund allowed per transaction.
      const activeExists = refunds.some((r) => r.transaction_id === transactionId && ["pending", "processed"].includes(r.status));
      if (activeExists) {
        throw new ApiError(409, "ALREADY_REFUNDED", "This transaction already has a refund in progress or completed.");
      }
      const record = {
        id: `refund_${refunds.length + 1}`,
        transaction_id: transactionId,
        merchant_id: merchantId,
        amount_minor: amountMinor,
        status: "pending",
        provider_refund_id: null,
        reason: reason || null,
        initiated_by_user_id: initiatedByUserId,
        created_at: new Date().toISOString(),
        processed_at: null,
      };
      refunds.push(record);
      return record;
    },
    async markRefundResult(id, { status, providerRefundId }) {
      const record = refunds.find((r) => r.id === id);
      if (!record) return undefined;
      record.status = status;
      if (providerRefundId) record.provider_refund_id = providerRefundId;
      if (status === "processed") record.processed_at = new Date().toISOString();
      return record;
    },
    async listRefundsForMerchant(merchantId) {
      return refunds.filter((r) => r.merchant_id === merchantId);
    },
    async getActiveRefundForTransaction(transactionId) {
      return refunds.find((r) => r.transaction_id === transactionId && ["pending", "processed"].includes(r.status)) || null;
    },
    _all() {
      return refunds;
    },
  };
}
