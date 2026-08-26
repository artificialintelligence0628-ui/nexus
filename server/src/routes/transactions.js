import { Router } from "express";
import crypto from "node:crypto";
import { requireAuth } from "../middleware/auth.js";
import { requireApiKey } from "../middleware/apiKeyAuth.js";
import { ApiError } from "../middleware/errorHandler.js";
import * as paystack from "../providers/paystack.js";
import {
  createPendingTransaction,
  getTransactionByReference,
  markTransactionResult,
  listTransactionsForMerchant,
} from "../store/transactions.js";
import { getActiveWebhookEndpoints, enqueueWebhookDelivery } from "../store/webhooks.js";
import { recordAudit } from "../store/auditLog.js";

const router = Router();

// ── PUBLIC INTEGRATION API (authenticated via merchant API key) ────────
// This is the whole surface documented in the "integrate in under 15
// minutes" developer docs: initialize + verify.

router.post("/initialize", requireApiKey, async (req, res, next) => {
  try {
    const { email, amount, reference: customerSuppliedRef, customerReference, idempotencyKey } = req.body;
    if (!email || !amount) {
      throw new ApiError(400, "MISSING_FIELDS", "email and amount (in pesewas) are required.");
    }

    const reference = customerSuppliedRef || `nx_${crypto.randomBytes(10).toString("hex")}`;

    const txn = await createPendingTransaction({
      merchantId: req.merchant.id,
      mode: req.txnMode,
      reference,
      amountMinor: amount,
      customerEmail: email,
      customerReference,
      idempotencyKey,
    });

    // If this came back as an existing txn (idempotent retry) and already
    // has a provider session, don't re-initialize with Paystack.
    if (txn.provider_reference) {
      return res.status(200).json({ reference: txn.reference, authorizationUrl: null, note: "Already initialized." });
    }

    const callbackUrl = `${process.env.APP_BASE_URL}/checkout/callback?reference=${reference}`;
    const init = await paystack.initializeTransaction({
      email,
      amountMinor: amount,
      reference,
      callbackUrl,
      metadata: { merchantId: req.merchant.id, customerReference },
    });

    await markTransactionResult(reference, { status: "pending", providerReference: init.providerReference });

    res.status(201).json({ reference, authorizationUrl: init.authorizationUrl });
  } catch (err) {
    next(err);
  }
});

router.get("/verify/:reference", requireApiKey, async (req, res, next) => {
  try {
    const result = await verifyAndSync(req.params.reference);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Also allow the hosted-checkout callback page (frontend) to verify without
// requiring the merchant's secret key client-side — scoped to just status.
router.get("/verify-public/:reference", async (req, res, next) => {
  try {
    const result = await verifyAndSync(req.params.reference);
    res.json({ status: result.status, reference: result.reference });
  } catch (err) {
    next(err);
  }
});

async function verifyAndSync(reference) {
  const existing = await getTransactionByReference(reference);
  if (!existing) throw new ApiError(404, "NOT_FOUND", "No transaction found for this reference.");

  const verified = await paystack.verifyTransaction(reference);
  const failureReason = verified.status === "failed" ? paystack.humanizeFailure(verified.gatewayResponse) : null;

  const updated = await markTransactionResult(reference, {
    status: verified.status,
    providerReference: verified.providerReference,
    channel: verified.channel,
    failureReason,
    providerRawStatus: verified.rawStatus,
  });

  await recordAudit({ merchantId: updated.merchant_id, action: "transaction.verified", entityType: "transaction", entityId: updated.id, detail: { status: updated.status } });

  if (["success", "failed"].includes(verified.status)) {
    await dispatchWebhook(updated);
  }

  return updated;
}

async function dispatchWebhook(txn) {
  const endpoints = await getActiveWebhookEndpoints(txn.merchant_id);
  for (const endpoint of endpoints) {
    await enqueueWebhookDelivery({
      webhookEndpointId: endpoint.id,
      transactionId: txn.id,
      eventType: txn.status === "success" ? "charge.success" : "charge.failed",
      payload: {
        event: txn.status === "success" ? "charge.success" : "charge.failed",
        data: {
          reference: txn.reference,
          amount: txn.amount_minor,
          currency: txn.currency,
          status: txn.status,
          channel: txn.channel,
          customerReference: txn.customer_reference,
        },
      },
    });
  }
}

export { verifyAndSync, dispatchWebhook };

// ── DASHBOARD API (JWT auth) ────────────────────────────────────────────

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const { limit, offset, mode } = req.query;
    const rows = await listTransactionsForMerchant(req.user.merchantId, {
      limit: Number(limit) || 50,
      offset: Number(offset) || 0,
      mode,
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

export default router;
