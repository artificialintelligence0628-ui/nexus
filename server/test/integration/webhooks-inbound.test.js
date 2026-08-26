import { test, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import esmock from "esmock";
import request from "supertest";
import { buildRawTestApp } from "../helpers/testApp.js";
import { createFakeTransactionsStore } from "../helpers/fakeTransactionsStore.js";
import { createFakeWebhookEventsStore } from "../helpers/fakeWebhookEventsStore.js";
import { createFakeRefundsStore } from "../helpers/fakeRefundsStore.js";
import { createFakePayoutsStore } from "../helpers/fakePayoutsStore.js";

const WEBHOOK_SECRET = "sk_test_webhook_fixture";

function sign(body) {
  return crypto.createHmac("sha512", WEBHOOK_SECRET).update(body).digest("hex");
}

// Waits a tick for the route's fire-and-forget background processing
// (it responds 200 immediately, then processes — see the comment in
// routes/webhooks.js for why) to actually finish before we assert on it.
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

async function buildApp({ paystackOverrides = {}, txnSeed = [], payoutSeed = [] } = {}) {
  const txnStore = createFakeTransactionsStore(txnSeed);
  const eventsStore = createFakeWebhookEventsStore();
  const refundStore = createFakeRefundsStore();
  const payoutStore = createFakePayoutsStore(payoutSeed);
  const dispatchCalls = [];

  const fakePaystack = {
    verifyWebhookSignature: (rawBody, signatureHeader) => signatureHeader === sign(rawBody),
    verifyTransaction: async () => ({ status: "success", channel: "card", providerReference: "psk_ref", rawStatus: "success" }),
    humanizeFailure: (raw) => `Humanized: ${raw}`,
    ...paystackOverrides,
  };

  const router = await esmock("../../src/routes/webhooks.js", {
    "../../src/providers/paystack.js": fakePaystack,
    "../../src/store/webhooks.js": eventsStore,
    "../../src/store/transactions.js": txnStore,
    "../../src/store/refunds.js": refundStore,
    "../../src/store/payouts.js": payoutStore,
    "../../src/store/auditLog.js": { recordAudit: async () => {} },
    "../../src/middleware/auth.js": { requireAuth: (req, _res, next) => { req.user = { merchantId: "m1", userId: "u1" }; next(); } },
    "../../src/routes/transactions.js": { dispatchWebhook: async (txn) => { dispatchCalls.push(txn); } },
  });

  const app = buildRawTestApp(router.default);
  return { app, txnStore, eventsStore, refundStore, payoutStore, dispatchCalls };
}

describe("POST /paystack (inbound webhook receiver)", () => {
  test("processes a validly signed charge.success event and updates the ledger", async () => {
    const { app, txnStore, dispatchCalls } = await buildApp({
      txnSeed: [{ reference: "ref_1", merchant_id: "m1", status: "pending", amount_minor: 5000, currency: "GHS" }],
    });
    const payload = JSON.stringify({ event: "charge.success", data: { reference: "ref_1" } });
    const body = Buffer.from(payload);

    const res = await request(app)
      .post("/paystack")
      .set("Content-Type", "application/json")
      .set("X-Paystack-Signature", sign(body))
      .send(payload);

    assert.equal(res.status, 200);
    await flush();

    const stored = await txnStore.getTransactionByReference("ref_1");
    assert.equal(stored.status, "success", "should re-verify server-side and update the ledger, not just trust the payload");
    assert.equal(dispatchCalls.length, 1, "should dispatch the merchant webhook after confirming");
  });

  test("rejects a tampered/invalid signature WITHOUT touching the ledger", async () => {
    const { app, txnStore, eventsStore } = await buildApp({
      txnSeed: [{ reference: "ref_2", merchant_id: "m1", status: "pending", amount_minor: 5000, currency: "GHS" }],
    });
    const payload = JSON.stringify({ event: "charge.success", data: { reference: "ref_2" } });
    const body = Buffer.from(payload);

    const res = await request(app)
      .post("/paystack")
      .set("Content-Type", "application/json")
      .set("X-Paystack-Signature", "totally-fake-signature")
      .send(payload);

    // Still 200 — this is intentional (see the route's comment: always ack
    // quickly so Paystack doesn't retry-storm us), but the ledger must be
    // untouched and the invalid signature must be on record.
    assert.equal(res.status, 200);
    await flush();

    const stored = await txnStore.getTransactionByReference("ref_2");
    assert.equal(stored.status, "pending", "an unsigned/invalid webhook must never move the ledger");

    const logged = eventsStore._events()[0];
    assert.equal(logged.signature_valid, false);
    assert.match(logged.processing_error, /Invalid signature/);
  });

  test("still acks 200 even if downstream processing throws, but records the error", async () => {
    const { app, eventsStore } = await buildApp({
      paystackOverrides: {
        verifyTransaction: async () => { throw new Error("Paystack verify endpoint timed out"); },
      },
      txnSeed: [{ reference: "ref_3", merchant_id: "m1", status: "pending", amount_minor: 5000, currency: "GHS" }],
    });
    const payload = JSON.stringify({ event: "charge.success", data: { reference: "ref_3" } });
    const body = Buffer.from(payload);

    const res = await request(app)
      .post("/paystack")
      .set("Content-Type", "application/json")
      .set("X-Paystack-Signature", sign(body))
      .send(payload);

    assert.equal(res.status, 200);
    await flush();

    const logged = eventsStore._events()[0];
    assert.equal(logged.signature_valid, true);
    assert.match(logged.processing_error, /timed out/);
  });

  test("transfer.success confirms a payout as paid, only via this webhook — not before", async () => {
    const { app, payoutStore } = await buildApp({
      payoutSeed: [{ id: "payout_1", merchant_id: "m1", provider_transfer_code: "TRF_abc", status: "processing" }],
    });
    const payload = JSON.stringify({ event: "transfer.success", data: { transfer_code: "TRF_abc" } });
    const body = Buffer.from(payload);

    await request(app)
      .post("/paystack")
      .set("Content-Type", "application/json")
      .set("X-Paystack-Signature", sign(body))
      .send(payload);

    await flush();

    const payout = payoutStore._all()[0];
    assert.equal(payout.status, "paid");
  });

  test("transfer.failed marks the payout failed with a reason, doesn't just vanish", async () => {
    const { app, payoutStore } = await buildApp({
      payoutSeed: [{ id: "payout_2", merchant_id: "m1", provider_transfer_code: "TRF_def", status: "processing" }],
    });
    const payload = JSON.stringify({ event: "transfer.failed", data: { transfer_code: "TRF_def", reason: "Invalid account number" } });
    const body = Buffer.from(payload);

    await request(app)
      .post("/paystack")
      .set("Content-Type", "application/json")
      .set("X-Paystack-Signature", sign(body))
      .send(payload);

    await flush();

    const payout = payoutStore._all()[0];
    assert.equal(payout.status, "failed");
    assert.match(payout.notes, /Invalid account number/);
  });
});
