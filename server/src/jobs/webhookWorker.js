import { getDueDeliveries, recordDeliveryAttempt, signPayload } from "../store/webhooks.js";

// Polls for due webhook deliveries and attempts to send each one, applying
// exponential backoff on failure (see BACKOFF_MINUTES in store/webhooks.js).
// For MVP scale (a handful of pilot merchants) a simple interval poller is
// fine — no queue infra needed yet.
export function startWebhookWorker({ intervalMs = 15_000 } = {}) {
  const tick = async () => {
    try {
      const due = await getDueDeliveries(20);
      for (const delivery of due) {
        await attemptDelivery(delivery);
      }
    } catch (err) {
      console.error("[webhook-worker] tick failed", err);
    }
  };
  tick();
  return setInterval(tick, intervalMs);
}

async function attemptDelivery(delivery) {
  const signature = signPayload(delivery.secret, delivery.payload);
  try {
    const res = await fetch(delivery.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Nexus-Signature": signature,
      },
      body: JSON.stringify(delivery.payload),
      signal: AbortSignal.timeout(10_000),
    });
    const body = await res.text().catch(() => "");
    await recordDeliveryAttempt(delivery.id, {
      success: res.ok,
      responseStatus: res.status,
      responseBody: body.slice(0, 2000),
    });
  } catch (err) {
    await recordDeliveryAttempt(delivery.id, {
      success: false,
      responseStatus: 0,
      responseBody: String(err.message).slice(0, 2000),
    });
  }
}
