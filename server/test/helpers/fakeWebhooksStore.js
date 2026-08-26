export function createFakeWebhooksStore({ endpoints = [] } = {}) {
  const deliveries = [];
  return {
    async getActiveWebhookEndpoints(merchantId) {
      return endpoints.filter((e) => e.merchant_id === merchantId);
    },
    async enqueueWebhookDelivery(params) {
      const record = { id: `wd_${deliveries.length + 1}`, ...params };
      deliveries.push(record);
      return record;
    },
    // Test-only accessor.
    _deliveries() {
      return deliveries;
    },
  };
}
