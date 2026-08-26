import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import * as paystack from "../providers/paystack.js";
import { getTransactionById } from "../store/transactions.js";
import { createRefund, markRefundResult, listRefundsForMerchant, getActiveRefundForTransaction } from "../store/refunds.js";
import { recordAudit } from "../store/auditLog.js";

const router = Router();

router.get("/", requireAuth, async (req, res, next) => {
  try {
    res.json(await listRefundsForMerchant(req.user.merchantId));
  } catch (err) {
    next(err);
  }
});

// Full-refund only for MVP (partial refunds are a v2 item, not in the
// non-negotiable scope).
router.post("/", requireAuth, async (req, res, next) => {
  try {
    const { transactionId, reason } = req.body;
    if (!transactionId) throw new ApiError(400, "MISSING_FIELDS", "transactionId is required.");

    const txn = await getTransactionById(transactionId);
    if (!txn || txn.merchant_id !== req.user.merchantId) {
      throw new ApiError(404, "NOT_FOUND", "Transaction not found.");
    }
    if (txn.status !== "success") {
      throw new ApiError(400, "NOT_REFUNDABLE", "Only successful transactions can be refunded.");
    }

    // Fast, friendly pre-check for the common case (someone double-clicking
    // "Refund", or a merchant retrying after not seeing a response). The
    // database's unique index (see migrations/003_prevent_double_refund.sql)
    // is what actually closes the race-condition window — this is just a
    // nicer error message for the non-race case.
    const existingRefund = await getActiveRefundForTransaction(txn.id);
    if (existingRefund) {
      throw new ApiError(409, "ALREADY_REFUNDED", "This transaction already has a refund in progress or completed.");
    }

    const refund = await createRefund({
      transactionId: txn.id,
      merchantId: req.user.merchantId,
      amountMinor: txn.amount_minor,
      reason,
      initiatedByUserId: req.user.userId,
    });

    try {
      const providerResult = await paystack.refundTransaction({
        providerReference: txn.provider_reference,
        amountMinor: txn.amount_minor,
      });
      // Paystack processes refunds async — we mark 'pending' here and flip
      // to 'processed' when the refund.processed webhook lands.
      await markRefundResult(refund.id, { status: "pending", providerRefundId: providerResult.providerRefundId });
    } catch (err) {
      await markRefundResult(refund.id, { status: "failed" });
      throw err;
    }

    await recordAudit({
      merchantId: req.user.merchantId,
      actorUserId: req.user.userId,
      action: "refund.initiated",
      entityType: "refund",
      entityId: refund.id,
      detail: { transactionId: txn.id, amountMinor: txn.amount_minor },
    });

    res.status(201).json(refund);
  } catch (err) {
    next(err);
  }
});

export default router;
