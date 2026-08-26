export function createFakePayoutsStore(seed = []) {
  const payouts = [...seed];
  let counter = payouts.length;

  return {
    async createPayout({ merchantId, amountMinor, destinationType, destinationLabel, scheduledFor, createdByUserId, notes, reference }) {
      const record = {
        id: `payout_${++counter}`,
        merchant_id: merchantId,
        amount_minor: amountMinor,
        currency: "GHS",
        status: "scheduled",
        destination_type: destinationType,
        destination_label: destinationLabel,
        scheduled_for: scheduledFor || null,
        paid_at: null,
        notes: notes || null,
        reference,
        provider_transfer_code: null,
        otp_required: false,
        created_by_user_id: createdByUserId || null,
        created_at: new Date().toISOString(),
      };
      payouts.push(record);
      return record;
    },

    async getPayoutById(id) {
      return payouts.find((p) => p.id === id) || null;
    },

    async getPayoutByTransferCode(transferCode) {
      return payouts.find((p) => p.provider_transfer_code === transferCode) || null;
    },

    // Mirrors the real store's atomic UPDATE...WHERE status='scheduled' —
    // only succeeds once per payout, which is the whole point.
    async claimPayoutForDisbursement(id) {
      const record = payouts.find((p) => p.id === id);
      if (!record || record.status !== "scheduled") return null;
      record.status = "processing";
      return record;
    },

    async markPayoutInitiated(id, { transferCode, otpRequired, status }) {
      const record = payouts.find((p) => p.id === id);
      if (!record) return undefined;
      record.provider_transfer_code = transferCode;
      record.otp_required = otpRequired;
      record.status = status;
      return record;
    },

    async updatePayoutStatus(id, { status, notes }) {
      const record = payouts.find((p) => p.id === id);
      if (!record) return undefined;
      record.status = status;
      if (notes) record.notes = notes;
      if (status === "paid") record.paid_at = new Date().toISOString();
      return record;
    },

    async listPayoutsForMerchant(merchantId) {
      return payouts.filter((p) => p.merchant_id === merchantId);
    },

    async getMerchantBalanceMinor() {
      return 100_000; // GH₵1000.00 — fixed fixture balance for tests
    },

    _all() {
      return payouts;
    },
  };
}
