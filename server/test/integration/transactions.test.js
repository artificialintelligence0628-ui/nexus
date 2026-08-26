import { test, describe } from "node:test";
import assert from "node:assert/strict";
import esmock from "esmock";
import request from "supertest";
import { buildTestApp } from "../helpers/testApp.js";
import { createFakeTransactionsStore } from "../helpers/fakeTransactionsStore.js";
import { createFakeWebhooksStore } from "../helpers/fakeWebhooksStore.js";

const FAKE_MERCHANT = { id: "merchant_1", is_live_enabled: true };

// Builds a fresh app + fresh in-memory stores for every test, with a
// configurable fake Paystack (each test controls what "Paystack" says
// happened) — this is what lets us test OUR logic (idempotency, webhook
// dispatch on success/failure, ledger updates) without a real network call
// or a real database.
async function buildApp({ paystackOverrides = {}, webhookEndpoints = [] } = {}) {
  const txnStore = createFakeTransactionsStore();
  const webhookStore = createFakeWebhooksStore({ endpoints: webhookEndpoints });

  const fakePaystack = {
    initializeTransaction: async () => ({ authorizationUrl: "https://paystack.test/pay/abc", providerReference: "psk_ref_1" }),
    verifyTransaction: async () => ({ status: "success", channel: "card", providerReference: "psk_ref_1", rawStatus: "success" }),
    humanizeFailure: (raw) => `Humanized: ${raw}`,
    ...paystackOverrides,
  };

  const router = await esmock("../../src/routes/transactions.js", {
    "../../src/providers/paystack.js": fakePaystack,
    "../../src/store/transactions.js": txnStore,
    "../../src/store/webhooks.js": webhookStore,
    "../../src/store/auditLog.js": { recordAudit: async () => {} },
    "../../src/middleware/apiKeyAuth.js": {
      requireApiKey: (req, _res, next) => {
        req.merchant = FAKE_MERCHANT;
        req.txnMode = "test";
        next();
      },
    },
    "../../src/middleware/auth.js": {
      requireAuth: (req, _res, next) => {
        req.user = { merchantId: FAKE_MERCHANT.id, userId: "user_1", role: "owner" };
        next();
      },
    },
  });

  const app = buildTestApp(router.default);
  return { app, txnStore, webhookStore };
}

describe("POST /initialize", () => {
  test("creates a pending transaction and returns an authorization URL", async () => {
    const { app } = await buildApp();
    const res = await request(app)
      .post("/initialize")
      .send({ email: "customer@example.com", amount: 5000 });

    assert.equal(res.status, 201);
    assert.equal(res.body.authorizationUrl, "https://paystack.test/pay/abc");
    assert.ok(res.body.reference);
  });

  test("rejects a request missing required fields", async () => {
    const { app } = await buildApp();
    const res = await request(app).post("/initialize").send({ email: "customer@example.com" });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "MISSING_FIELDS");
  });

  test("is idempotent: retrying with the same idempotencyKey does not call Paystack twice", async () => {
    let callCount = 0;
    const { app } = await buildApp({
      paystackOverrides: {
        initializeTransaction: async () => {
          callCount += 1;
          return { authorizationUrl: "https://paystack.test/pay/once", providerReference: "psk_once" };
        },
      },
    });

    const payload = { email: "customer@example.com", amount: 5000, idempotencyKey: "retry-key-1" };
    const first = await request(app).post("/initialize").send(payload);
    const second = await request(app).post("/initialize").send(payload);

    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(second.body.reference, first.body.reference);
    assert.equal(second.body.note, "Already initialized.");
    assert.equal(callCount, 1, "Paystack should only be called once for a retried idempotency key");
  });

  test("rejects a genuinely duplicate reference (not an idempotency retry) with a clear error, not a raw DB crash", async () => {
    const { app } = await buildApp();

    const first = await request(app).post("/initialize").send({ email: "a@b.com", amount: 5000, reference: "order-123" });
    // Same reference, but no idempotencyKey — this is a real conflict
    // (e.g. the merchant reused an order ID), not a safe retry.
    const second = await request(app).post("/initialize").send({ email: "a@b.com", amount: 5000, reference: "order-123" });

    assert.equal(first.status, 201);
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, "DUPLICATE_REFERENCE");
  });
});

describe("GET /verify/:reference", () => {
  test("returns 404 for an unknown reference", async () => {
    const { app } = await buildApp();
    const res = await request(app).get("/verify/does-not-exist");
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, "NOT_FOUND");
  });

  test("on success: updates the ledger and dispatches a charge.success webhook", async () => {
    const { app, txnStore, webhookStore } = await buildApp({
      webhookEndpoints: [{ id: "endpoint_1", merchant_id: FAKE_MERCHANT.id }],
    });

    await request(app).post("/initialize").send({ email: "a@b.com", amount: 5000, reference: "ref_success" });
    const res = await request(app).get("/verify/ref_success");

    assert.equal(res.status, 200);
    assert.equal(res.body.status, "success");

    const stored = await txnStore.getTransactionByReference("ref_success");
    assert.equal(stored.status, "success");
    assert.ok(stored.verified_at, "verified_at should be set on a terminal status");

    const deliveries = webhookStore._deliveries();
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].eventType, "charge.success");
  });

  test("on failure: humanizes the failure reason and dispatches a charge.failed webhook", async () => {
    const { app, txnStore, webhookStore } = await buildApp({
      paystackOverrides: {
        verifyTransaction: async () => ({
          status: "failed", channel: "card", providerReference: "psk_ref_2", rawStatus: "failed", gatewayResponse: "Insufficient Funds",
        }),
      },
      webhookEndpoints: [{ id: "endpoint_1", merchant_id: FAKE_MERCHANT.id }],
    });

    await request(app).post("/initialize").send({ email: "a@b.com", amount: 5000, reference: "ref_failed" });
    const res = await request(app).get("/verify/ref_failed");

    assert.equal(res.status, 200);
    assert.equal(res.body.status, "failed");
    assert.equal(res.body.failure_reason, "Humanized: Insufficient Funds");

    const stored = await txnStore.getTransactionByReference("ref_failed");
    assert.equal(stored.status, "failed");

    const deliveries = webhookStore._deliveries();
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].eventType, "charge.failed");
  });

  test("does NOT dispatch a webhook while still pending", async () => {
    const { app, webhookStore } = await buildApp({
      paystackOverrides: {
        verifyTransaction: async () => ({ status: "pending", channel: null, providerReference: "psk_ref_3", rawStatus: "pending" }),
      },
      webhookEndpoints: [{ id: "endpoint_1", merchant_id: FAKE_MERCHANT.id }],
    });

    await request(app).post("/initialize").send({ email: "a@b.com", amount: 5000, reference: "ref_pending" });
    await request(app).get("/verify/ref_pending");

    assert.equal(webhookStore._deliveries().length, 0);
  });
});

describe("GET / (dashboard listing)", () => {
  test("only returns the authenticated merchant's own transactions", async () => {
    const { app, txnStore } = await buildApp();
    // Seed a transaction belonging to a DIFFERENT merchant directly into the store.
    await txnStore.createPendingTransaction({
      merchantId: "someone_elses_merchant", mode: "test", reference: "not_mine", amountMinor: 1000, customerEmail: "x@y.com",
    });
    await request(app).post("/initialize").send({ email: "a@b.com", amount: 2000, reference: "mine" });

    const res = await request(app).get("/");
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].reference, "mine");
  });
});
