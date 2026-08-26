import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import * as paystack from "../providers/paystack.js";
import {
  logProviderEvent,
  markProviderEventProcessed,
  createWebhookEndpoint,
  getActiveWebhookEndpoints,
  listDeliveriesForMerchant,
  replayDelivery,
} from "../store/webhooks.js";
import { markTransactionResult, getTransactionByProviderReference } from "../store/transactions.js";
import { markRefundResult } from "../store/refunds.js";
import { getPayoutByTransferCode, updatePayoutStatus } from "../store/payouts.js";
import { recordAudit } from "../store/auditLog.js";
import { dispatchWebhook } from "./transactions.js";

const router = Router();

// ── INBOUND: Paystack -> us ─────────────────────────────────────────────
// Registered in the Paystack dashboard as: {APP_BASE_URL}/api/webhooks/paystack
// NOTE: this route needs the raw request body for signature verification —
// see index.js, where express.raw() is applied to this exact path.
router.post("/paystack", async (req, res) => {
  const signature = req.headers["x-paystack-signature"];
  const rawBody = req.body; // Buffer, thanks to express.raw() on this route
  const signatureValid = paystack.verifyWebhookSignature(rawBody, signature);

  let payload;
  try {
    payload = JSON.parse(rawBody.toString("utf8"));
  } catch {
    payload = {};
  }

  const event = await logProviderEvent({
    eventType: payload.event,
    signatureValid,
    rawPayload: payload,
  });

  // Always 200 quickly once logged — Paystack retries on non-2xx, and we've
  // already durably recorded the raw event even if our processing below
  // throws. Reprocessing failed events is a job for an admin tool, not a
  // Paystack retry storm.
  res.sendStatus(200);

  if (!signatureValid) {
    await markProviderEventProcessed(event.id, "Invalid signature — ignored.");
    return;
  }

  try {
    await processPaystackEvent(payload);
    await markProviderEventProcessed(event.id, null);
  } catch (err) {
    await markProviderEventProcessed(event.id, err.message);
  }
});

async function processPaystackEvent(payload) {
  if (payload.event === "charge.success" || payload.event === "charge.failed") {
    const reference = payload.data.reference;
    const verified = await paystack.verifyTransaction(reference); // re-verify server-side, don't trust payload alone
    const updated = await markTransactionResult(reference, {
      status: verified.status,
      providerReference: verified.providerReference,
      channel: verified.channel,
      failureReason: verified.status === "failed" ? paystack.humanizeFailure(verified.gatewayResponse) : null,
      providerRawStatus: verified.rawStatus,
    });
    if (updated) await dispatchWebhook(updated);
  }

  if (payload.event === "refund.processed" || payload.event === "refund.failed") {
    const txn = await getTransactionByProviderReference(String(payload.data.transaction_reference || payload.data.transaction?.reference));
    if (txn) {
      // In a fuller build we'd look up the specific refund row by
      // provider_refund_id; for MVP we log it via provider_events for
      // manual reconciliation if the direct match isn't found.
      await markRefundResult(payload.data.id, {
        status: payload.event === "refund.processed" ? "processed" : "failed",
        providerRefundId: String(payload.data.id),
      }).catch(() => {});
    }
  }

  // This is the event that finally confirms a payout actually landed in
  // the merchant's account (or definitively failed/reversed). Everything
  // before this point — disburse, OTP finalize — is just "we told Paystack
  // to do it"; this is Paystack telling us what actually happened.
  if (["transfer.success", "transfer.failed", "transfer.reversed"].includes(payload.event)) {
    const transferCode = payload.data.transfer_code;
    const payout = await getPayoutByTransferCode(transferCode);
    if (payout) {
      const status = payload.event === "transfer.success" ? "paid" : "failed";
      await updatePayoutStatus(payout.id, {
        status,
        notes: payload.event !== "transfer.success" ? `Paystack: ${payload.data.reason || payload.event}` : undefined,
      });
      await recordAudit({
        merchantId: payout.merchant_id, action: `payout.${status}_via_webhook`,
        entityType: "payout", entityId: payout.id, detail: { event: payload.event },
      });
    }
  }
}

// ── MERCHANT-FACING: configure endpoint, view logs, replay ─────────────

router.post("/endpoints", requireAuth, async (req, res, next) => {
  try {
    const { url } = req.body;
    if (!url) throw new ApiError(400, "MISSING_URL", "url is required.");
    const endpoint = await createWebhookEndpoint(req.user.merchantId, url);
    res.status(201).json(endpoint); // includes `secret` once, for the merchant to store
  } catch (err) {
    next(err);
  }
});

router.get("/endpoints", requireAuth, async (req, res, next) => {
  try {
    res.json(await getActiveWebhookEndpoints(req.user.merchantId));
  } catch (err) {
    next(err);
  }
});

router.get("/deliveries", requireAuth, async (req, res, next) => {
  try {
    res.json(await listDeliveriesForMerchant(req.user.merchantId));
  } catch (err) {
    next(err);
  }
});

router.post("/deliveries/:id/replay", requireAuth, async (req, res, next) => {
  try {
    res.json(await replayDelivery(req.params.id));
  } catch (err) {
    next(err);
  }
});

export default router;
