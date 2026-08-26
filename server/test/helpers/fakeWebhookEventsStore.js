// Fake for the inbound provider_events log (store/webhooks.js's event-log
// half — separate from its outbound-delivery half, which
// fakeWebhooksStore.js covers).
export function createFakeWebhookEventsStore() {
  const events = [];
  const endpoints = [];
  return {
    async logProviderEvent({ provider = "paystack", eventType, signatureValid, rawPayload }) {
      const record = { id: `event_${events.length + 1}`, provider, event_type: eventType, signature_valid: signatureValid, raw_payload: rawPayload, processed_at: null, processing_error: null };
      events.push(record);
      return record;
    },
    async markProviderEventProcessed(id, error) {
      const record = events.find((e) => e.id === id);
      if (record) {
        record.processed_at = new Date().toISOString();
        record.processing_error = error || null;
      }
    },
    async createWebhookEndpoint(merchantId, url) {
      const record = { id: `endpoint_${endpoints.length + 1}`, merchant_id: merchantId, url, secret: "fake_secret", is_active: true };
      endpoints.push(record);
      return record;
    },
    async getActiveWebhookEndpoints(merchantId) {
      return endpoints.filter((e) => e.merchant_id === merchantId && e.is_active);
    },
    async listDeliveriesForMerchant() {
      return [];
    },
    async replayDelivery(id) {
      return { id, status: "pending" };
    },
    _events() {
      return events;
    },
  };
}
