// Scoped to exactly what routes/payouts.js needs from store/merchants.js —
// not a full fake of every merchant store function.
export function createFakeMerchantsStore(seed = []) {
  const merchants = [...seed];
  return {
    async getMerchantById(id) {
      return merchants.find((m) => m.id === id) || null;
    },
    async setPaystackRecipientCode(id, recipientCode) {
      const record = merchants.find((m) => m.id === id);
      if (record) record.paystack_recipient_code = recipientCode;
      return record;
    },
    _all() {
      return merchants;
    },
  };
}
