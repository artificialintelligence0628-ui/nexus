import { test, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

// These two functions are pure (no network calls), so we test them directly
// against the real module — no mocking needed. Everything else in
// paystack.js talks to the network and is exercised via the integration
// tests instead, with this module mocked out.

process.env.PAYSTACK_SECRET_KEY = "sk_test_fixture_secret";
const { verifyWebhookSignature, humanizeFailure } = await import("../../src/providers/paystack.js");

describe("verifyWebhookSignature", () => {
  test("accepts a correctly signed payload", () => {
    const body = Buffer.from(JSON.stringify({ event: "charge.success" }));
    const validSignature = crypto.createHmac("sha512", "sk_test_fixture_secret").update(body).digest("hex");
    assert.equal(verifyWebhookSignature(body, validSignature), true);
  });

  test("rejects a tampered payload", () => {
    const originalBody = Buffer.from(JSON.stringify({ event: "charge.success", amount: 100 }));
    const validSignature = crypto.createHmac("sha512", "sk_test_fixture_secret").update(originalBody).digest("hex");
    // Signature was computed for a different body — this is exactly what an
    // attacker trying to replay/modify a webhook would produce.
    const tamperedBody = Buffer.from(JSON.stringify({ event: "charge.success", amount: 999999 }));
    assert.equal(verifyWebhookSignature(tamperedBody, validSignature), false);
  });

  test("rejects a missing signature header", () => {
    const body = Buffer.from(JSON.stringify({ event: "charge.success" }));
    assert.equal(verifyWebhookSignature(body, undefined), false);
  });

  test("rejects an empty/garbage signature", () => {
    const body = Buffer.from(JSON.stringify({ event: "charge.success" }));
    assert.equal(verifyWebhookSignature(body, "not-a-real-signature"), false);
  });
});

describe("humanizeFailure", () => {
  test("maps known Paystack gateway responses to plain language", () => {
    assert.equal(humanizeFailure("Insufficient Funds"), "The customer's account had insufficient funds.");
    assert.equal(humanizeFailure("Declined"), "The card or account issuer declined this payment.");
  });

  test("falls back to the raw response for anything unrecognized, never crashes", () => {
    assert.equal(humanizeFailure("Some New Paystack Code We've Never Seen"), "Some New Paystack Code We've Never Seen");
  });

  test("has a safe fallback for a missing/empty response", () => {
    assert.equal(humanizeFailure(undefined), "The payment did not complete successfully.");
    assert.equal(humanizeFailure(""), "The payment did not complete successfully.");
  });
});
