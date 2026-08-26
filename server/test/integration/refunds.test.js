import { test, describe } from "node:test";
import assert from "node:assert/strict";
import esmock from "esmock";
import request from "supertest";
import { buildTestApp } from "../helpers/testApp.js";
import { createFakeTransactionsStore } from "../helpers/fakeTransactionsStore.js";
import { createFakeRefundsStore } from "../helpers/fakeRefundsStore.js";

const MERCHANT_ID = "merchant_1";
const OTHER_MERCHANT_ID = "merchant_2";

async function buildApp({ paystackOverrides = {} } = {}) {
  const txnStore = createFakeTransactionsStore();
  const refundStore = createFakeRefundsStore();

  const fakePaystack = {
    refundTransaction: async () => ({ providerRefundId: "psk_refund_1" }),
    ...paystackOverrides,
  };

  const router = await esmock("../../src/routes/refunds.js", {
    "../../src/providers/paystack.js": fakePaystack,
    "../../src/store/transactions.js": txnStore,
    "../../src/store/refunds.js": refundStore,
    "../../src/store/auditLog.js": { recordAudit: async () => {} },
    "../../src/middleware/auth.js": {
      requireAuth: (req, _res, next) => {
        req.user = { merchantId: MERCHANT_ID, userId: "user_1", role: "owner" };
        next();
      },
    },
  });

  const app = buildTestApp(router.default);
  return { app, txnStore, refundStore };
}

describe("POST /refunds", () => {
  test("refunds a successful transaction and marks it pending until the webhook confirms", async () => {
    const { app, txnStore, refundStore } = await buildApp();
    await txnStore.createPendingTransaction({ merchantId: MERCHANT_ID, mode: "test", reference: "ref_1", amountMinor: 5000, customerEmail: "a@b.com" });
    await txnStore.markTransactionResult("ref_1", { status: "success", providerReference: "psk_1" });
    const txn = await txnStore.getTransactionByReference("ref_1");

    const res = await request(app).post("/").send({ transactionId: txn.id, reason: "customer request" });

    assert.equal(res.status, 201);
    assert.equal(res.body.status, "pending");
    assert.equal(res.body.amount_minor, 5000);
    assert.equal(refundStore._all().length, 1);
  });

  test("rejects refunding a transaction that never succeeded", async () => {
    const { app, txnStore } = await buildApp();
    await txnStore.createPendingTransaction({ merchantId: MERCHANT_ID, mode: "test", reference: "ref_2", amountMinor: 5000, customerEmail: "a@b.com" });
    const txn = await txnStore.getTransactionByReference("ref_2"); // still 'pending'

    const res = await request(app).post("/").send({ transactionId: txn.id });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "NOT_REFUNDABLE");
  });

  test("rejects refunding a transaction belonging to a different merchant", async () => {
    const { app, txnStore } = await buildApp();
    await txnStore.createPendingTransaction({ merchantId: OTHER_MERCHANT_ID, mode: "test", reference: "ref_3", amountMinor: 5000, customerEmail: "a@b.com" });
    await txnStore.markTransactionResult("ref_3", { status: "success", providerReference: "psk_3" });
    const txn = await txnStore.getTransactionByReference("ref_3");

    const res = await request(app).post("/").send({ transactionId: txn.id });
    assert.equal(res.status, 404, "must not leak that the transaction exists at all, let alone let it be refunded");
  });

  test("marks the refund failed (not silently lost) if Paystack's refund call errors", async () => {
    const { app, txnStore, refundStore } = await buildApp({
      paystackOverrides: {
        refundTransaction: async () => { throw new Error("Paystack is down"); },
      },
    });
    await txnStore.createPendingTransaction({ merchantId: MERCHANT_ID, mode: "test", reference: "ref_4", amountMinor: 5000, customerEmail: "a@b.com" });
    await txnStore.markTransactionResult("ref_4", { status: "success", providerReference: "psk_4" });
    const txn = await txnStore.getTransactionByReference("ref_4");

    const res = await request(app).post("/").send({ transactionId: txn.id });

    assert.equal(res.status, 500, "the request itself surfaces the provider failure");
    const stored = refundStore._all()[0];
    assert.equal(stored.status, "failed", "but the ledger still has a record — nothing is silently dropped");
  });

  test("rejects a second refund attempt on a transaction that's already been refunded", async () => {
    const { app, txnStore } = await buildApp();
    await txnStore.createPendingTransaction({ merchantId: MERCHANT_ID, mode: "test", reference: "ref_5", amountMinor: 5000, customerEmail: "a@b.com" });
    await txnStore.markTransactionResult("ref_5", { status: "success", providerReference: "psk_5" });
    const txn = await txnStore.getTransactionByReference("ref_5");

    const first = await request(app).post("/").send({ transactionId: txn.id });
    const second = await request(app).post("/").send({ transactionId: txn.id });

    assert.equal(first.status, 201);
    assert.equal(second.status, 409, "must not allow refunding the same transaction twice");
    assert.equal(second.body.error.code, "ALREADY_REFUNDED");
  });

  test("rejects a request with no transactionId", async () => {
    const { app } = await buildApp();
    const res = await request(app).post("/").send({});
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "MISSING_FIELDS");
  });
});
