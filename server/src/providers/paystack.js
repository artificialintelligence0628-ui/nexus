import crypto from "node:crypto";

// This module is the ONLY place that knows about Paystack's API shape.
// Every other file talks to "the provider" through the functions exported
// here — that's what makes swapping/adding a provider later a matter of
// writing a new adapter with the same interface, not a rewrite.

const BASE_URL = process.env.PAYSTACK_BASE_URL || "https://api.paystack.co";
const SECRET_KEY = process.env.PAYSTACK_SECRET_KEY;

async function paystackFetch(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${SECRET_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body?.message || `Paystack request failed (${res.status})`);
    err.paystackStatus = res.status;
    err.paystackBody = body;
    throw err;
  }
  return body;
}

// Initialize a hosted-checkout transaction. Returns Paystack's
// authorization_url that we redirect the customer to.
export async function initializeTransaction({ email, amountMinor, reference, callbackUrl, metadata }) {
  const body = await paystackFetch("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email,
      amount: amountMinor, // Paystack expects amount in the lowest currency unit (pesewas)
      currency: "GHS",
      reference,
      callback_url: callbackUrl,
      channels: ["card", "mobile_money", "bank_transfer"],
      metadata,
    }),
  });
  return {
    authorizationUrl: body.data.authorization_url,
    accessCode: body.data.access_code,
    providerReference: body.data.reference,
  };
}

// Verify a transaction by our reference. This is the source of truth check
// we run both on the callback redirect AND independently via webhook —
// never trust the redirect alone, always verify server-side.
export async function verifyTransaction(reference) {
  const body = await paystackFetch(`/transaction/verify/${encodeURIComponent(reference)}`, {
    method: "GET",
  });
  const d = body.data;
  return {
    status: mapStatus(d.status),
    amountMinor: d.amount,
    currency: d.currency,
    channel: mapChannel(d.channel),
    providerReference: String(d.id),
    rawStatus: d.status,
    gatewayResponse: d.gateway_response,
    paidAt: d.paid_at,
  };
}

// Issue a refund. Paystack's refund endpoint is asynchronous — it queues
// the refund, so our refund row starts 'pending' and moves to 'processed'
// when the refund.processed webhook arrives.
export async function refundTransaction({ providerReference, amountMinor }) {
  const body = await paystackFetch("/refund", {
    method: "POST",
    body: JSON.stringify({
      transaction: providerReference,
      amount: amountMinor,
    }),
  });
  return { providerRefundId: String(body.data.id ?? body.data.transaction_reference ?? "") };
}

// Verify the X-Paystack-Signature header on inbound webhooks. This MUST
// pass before we ever act on a webhook payload.
export function verifyWebhookSignature(rawBody, signatureHeader) {
  if (!SECRET_KEY || !signatureHeader) return false;
  const hash = crypto.createHmac("sha512", SECRET_KEY).update(rawBody).digest("hex");
  return hash === signatureHeader;
}

// ── Transfers (payouts to merchants) ────────────────────────────────────
// This is a SEPARATE Paystack capability from collecting payments — it
// moves money OUT of your Paystack balance to a merchant's bank/MoMo
// account. It must be explicitly triggered; Paystack never does this on
// its own. Two steps: register a "recipient" once, then initiate (and
// possibly finalize with an OTP) a transfer to that recipient.

// Fetches Paystack's live bank/mobile-money-provider list for Ghana rather
// than hardcoding codes here — those codes are Paystack's to define and
// can change, so we always ask them directly instead of guessing.
export async function listBanks({ type = "ghipss" } = {}) {
  // type: "ghipss" for banks, "mobile_money" for MoMo providers
  const body = await paystackFetch(`/bank?currency=GHS&type=${type}`, { method: "GET" });
  return body.data.map((b) => ({ name: b.name, code: b.code }));
}

// Registers where a merchant's payouts should go. Returns a recipient_code
// which we store on the merchant so we don't re-create it every payout.
export async function createTransferRecipient({ type, name, accountNumber, bankCode }) {
  const body = await paystackFetch("/transferrecipient", {
    method: "POST",
    body: JSON.stringify({
      type, // "ghipss" (bank) or "mobile_money"
      name,
      account_number: accountNumber,
      bank_code: bankCode,
      currency: "GHS",
    }),
  });
  return { recipientCode: body.data.recipient_code };
}

// Initiates the actual money movement. Paystack may respond immediately
// with status "success", or with status "otp" if your account requires
// OTP confirmation per transfer (Paystack's default) — in which case you
// must call finalizeTransfer with the code sent to your registered phone.
export async function initiateTransfer({ amountMinor, recipientCode, reason, reference }) {
  const body = await paystackFetch("/transfer", {
    method: "POST",
    body: JSON.stringify({
      source: "balance",
      amount: amountMinor,
      recipient: recipientCode,
      reason,
      reference,
    }),
  });
  return {
    status: body.data.status, // 'success' | 'otp' | 'pending'
    transferCode: body.data.transfer_code,
  };
}

export async function finalizeTransfer({ transferCode, otp }) {
  const body = await paystackFetch("/transfer/finalize_transfer", {
    method: "POST",
    body: JSON.stringify({ transfer_code: transferCode, otp }),
  });
  return { status: body.data.status };
}

function mapStatus(paystackStatus) {
  switch (paystackStatus) {
    case "success":
      return "success";
    case "failed":
      return "failed";
    case "abandoned":
      return "abandoned";
    default:
      return "pending";
  }
}

function mapChannel(paystackChannel) {
  if (paystackChannel === "card") return "card";
  if (paystackChannel === "mobile_money") return "mobile_money";
  if (paystackChannel === "bank_transfer" || paystackChannel === "bank") return "bank_transfer";
  return null;
}

// Plain-language failure messages for the merchant dashboard — never show
// raw provider gateway_response strings to merchants.
export function humanizeFailure(gatewayResponse) {
  const map = {
    "Insufficient Funds": "The customer's account had insufficient funds.",
    "Declined": "The card or account issuer declined this payment.",
    "Invalid Transaction": "The payment attempt was invalid or malformed.",
    "Timeout": "The payment timed out before completion.",
  };
  return map[gatewayResponse] || gatewayResponse || "The payment did not complete successfully.";
}
