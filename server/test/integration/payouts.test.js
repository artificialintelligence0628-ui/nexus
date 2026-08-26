import { test, describe } from "node:test";
import assert from "node:assert/strict";
import esmock from "esmock";
import request from "supertest";
import { buildTestApp } from "../helpers/testApp.js";
import { createFakePayoutsStore } from "../helpers/fakePayoutsStore.js";
import { createFakeMerchantsStore } from "../helpers/fakeMerchantsStoreForPayouts.js";

const ADMIN_ACTOR = { userId: "admin_1", role: "super_admin" };

function fixtureMerchant(overrides = {}) {
  return {
    id: "merchant_1",
    settlement_account_number: "0123456789",
    settlement_bank_code: "058",
    settlement_account_name: "Test Merchant",
    settlement_momo_number: null,
    settlement_momo_bank_code: null,
    paystack_recipient_code: null,
    ...overrides,
  };
}

async function buildApp({ paystackOverrides = {}, merchantSeed = [fixtureMerchant()], payoutSeed = [] } = {}) {
  const payoutStore = createFakePayoutsStore(payoutSeed);
  const merchantStore = createFakeMerchantsStore(merchantSeed);

  const fakePaystack = {
    createTransferRecipient: async () => ({ recipientCode: "RCP_fixture" }),
    initiateTransfer: async () => ({ status: "success", transferCode: "TRF_fixture" }),
    finalizeTransfer: async () => ({ status: "success" }),
    ...paystackOverrides,
  };

  const router = await esmock("../../src/routes/payouts.js", {
    "../../src/providers/paystack.js": fakePaystack,
    "../../src/store/payouts.js": payoutStore,
    "../../src/store/merchants.js": merchantStore,
    "../../src/store/auditLog.js": { recordAudit: async () => {} },
    "../../src/middleware/auth.js": {
      requireAuth: (req, _res, next) => { req.user = ADMIN_ACTOR; next(); },
    },
  });

  const app = buildTestApp(router.default);
  return { app, payoutStore, merchantStore };
}

describe("POST /:id/disburse", () => {
  test("disburses successfully when Paystack doesn't require an OTP", async () => {
    const { app, payoutStore } = await buildApp({
      payoutSeed: [{ id: "payout_1", merchant_id: "merchant_1", status: "scheduled", amount_minor: 5000, destination_type: "bank", reference: "payout_ref_1" }],
    });

    const res = await request(app).post("/payout_1/disburse").send();

    assert.equal(res.status, 200);
    assert.equal(res.body.otpRequired, false);
    assert.equal(res.body.payout.status, "processing");
    assert.equal(payoutStore._all()[0].provider_transfer_code, "TRF_fixture");
  });

  test("leaves the payout awaiting OTP (status processing, otp_required true) when Paystack asks for one", async () => {
    const { app, payoutStore } = await buildApp({
      paystackOverrides: { initiateTransfer: async () => ({ status: "otp", transferCode: "TRF_otp" }) },
      payoutSeed: [{ id: "payout_1", merchant_id: "merchant_1", status: "scheduled", amount_minor: 5000, destination_type: "bank", reference: "payout_ref_1" }],
    });

    const res = await request(app).post("/payout_1/disburse").send();

    assert.equal(res.body.otpRequired, true);
    assert.equal(res.body.payout.status, "processing", "must NOT stay 'scheduled' — that would let 'Pay now' initiate a second real transfer");
    assert.equal(payoutStore._all()[0].otp_required, true);
  });

  test("CRITICAL: two concurrent disburse requests for the same payout only ever transfer money once", async () => {
    let transferCallCount = 0;
    const { app } = await buildApp({
      paystackOverrides: {
        initiateTransfer: async () => {
          transferCallCount += 1;
          // Simulate real network latency, widening the race window —
          // this is exactly the scenario the atomic claim has to survive.
          await new Promise((r) => setTimeout(r, 10));
          return { status: "success", transferCode: "TRF_race" };
        },
      },
      payoutSeed: [{ id: "payout_1", merchant_id: "merchant_1", status: "scheduled", amount_minor: 5000, destination_type: "bank", reference: "payout_ref_1" }],
    });

    const [first, second] = await Promise.all([
      request(app).post("/payout_1/disburse").send(),
      request(app).post("/payout_1/disburse").send(),
    ]);

    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [200, 409], "exactly one request succeeds, the other is rejected as already-actioned");
    assert.equal(transferCallCount, 1, "Paystack's Transfer API must only ever be called ONCE, no matter how the requests race");
  });

  test("rejects disbursing a payout that's already processing/paid/failed", async () => {
    const { app } = await buildApp({
      payoutSeed: [{ id: "payout_1", merchant_id: "merchant_1", status: "paid", amount_minor: 5000, destination_type: "bank", reference: "payout_ref_1" }],
    });
    const res = await request(app).post("/payout_1/disburse").send();
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "ALREADY_ACTIONED");
  });

  test("marks the payout 'failed' (never stuck, never reverted to 'scheduled') if Paystack errors outright", async () => {
    const { app, payoutStore } = await buildApp({
      paystackOverrides: {
        initiateTransfer: async () => { throw new Error("Paystack rejected the recipient"); },
      },
      payoutSeed: [{ id: "payout_1", merchant_id: "merchant_1", status: "scheduled", amount_minor: 5000, destination_type: "bank", reference: "payout_ref_1" }],
    });

    const res = await request(app).post("/payout_1/disburse").send();

    assert.equal(res.status, 500);
    const stored = payoutStore._all()[0];
    assert.equal(stored.status, "failed");
    assert.match(stored.notes, /Paystack rejected the recipient/);
  });

  test("rejects when the merchant hasn't set settlement details yet", async () => {
    const { app } = await buildApp({
      merchantSeed: [fixtureMerchant({ settlement_account_number: null, settlement_bank_code: null })],
      payoutSeed: [{ id: "payout_1", merchant_id: "merchant_1", status: "scheduled", amount_minor: 5000, destination_type: "bank", reference: "payout_ref_1" }],
    });
    const res = await request(app).post("/payout_1/disburse").send();
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "MISSING_SETTLEMENT_DETAILS");
  });
});

describe("POST /:id/finalize", () => {
  test("completes the transfer with a valid OTP", async () => {
    const { app, payoutStore } = await buildApp({
      payoutSeed: [{ id: "payout_1", merchant_id: "merchant_1", status: "processing", amount_minor: 5000, provider_transfer_code: "TRF_otp", otp_required: true, reference: "payout_ref_1" }],
    });
    const res = await request(app).post("/payout_1/finalize").send({ otp: "123456" });
    assert.equal(res.status, 200);
    assert.equal(res.body.otp_required, false);
    assert.equal(payoutStore._all()[0].status, "processing");
  });

  test("rejects finalizing a payout that isn't waiting on an OTP", async () => {
    const { app } = await buildApp({
      payoutSeed: [{ id: "payout_1", merchant_id: "merchant_1", status: "scheduled", amount_minor: 5000, otp_required: false, reference: "payout_ref_1" }],
    });
    const res = await request(app).post("/payout_1/finalize").send({ otp: "123456" });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "NO_OTP_PENDING");
  });

  test("marks the payout failed if the OTP itself is rejected by Paystack", async () => {
    const { app, payoutStore } = await buildApp({
      paystackOverrides: { finalizeTransfer: async () => ({ status: "failed" }) },
      payoutSeed: [{ id: "payout_1", merchant_id: "merchant_1", status: "processing", provider_transfer_code: "TRF_otp", otp_required: true, amount_minor: 5000, reference: "payout_ref_1" }],
    });
    const res = await request(app).post("/payout_1/finalize").send({ otp: "wrong" });
    assert.equal(res.body.status, "failed");
    assert.equal(payoutStore._all()[0].status, "failed");
  });
});
