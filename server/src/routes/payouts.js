import { Router } from "express";
import crypto from "node:crypto";
import { requireAuth, requireRole } from "../middleware/auth.js";
import {
  getMerchantBalanceMinor,
  createPayout,
  updatePayoutStatus,
  listPayoutsForMerchant,
  getPayoutById,
  markPayoutInitiated,
  claimPayoutForDisbursement,
} from "../store/payouts.js";
import { getMerchantById, setPaystackRecipientCode } from "../store/merchants.js";
import { ApiError } from "../middleware/errorHandler.js";
import { recordAudit } from "../store/auditLog.js";
import * as paystack from "../providers/paystack.js";

const router = Router();

// ── Merchant-facing: view own payouts + balance ─────────────────────────

router.get("/", requireAuth, async (req, res, next) => {
  try {
    const [payouts, balanceMinor] = await Promise.all([
      listPayoutsForMerchant(req.user.merchantId),
      getMerchantBalanceMinor(req.user.merchantId),
    ]);
    res.json({ payouts, availableBalanceMinor: balanceMinor });
  } catch (err) {
    next(err);
  }
});

// ── Admin-facing: view/manage ANY merchant's payouts ────────────────────

router.get("/admin/:merchantId", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    const merchant = await getMerchantById(req.params.merchantId);
    if (!merchant) throw new ApiError(404, "NOT_FOUND", "Merchant not found.");
    const [payouts, balanceMinor] = await Promise.all([
      listPayoutsForMerchant(req.params.merchantId),
      getMerchantBalanceMinor(req.params.merchantId),
    ]);
    res.json({ merchant, payouts, availableBalanceMinor: balanceMinor });
  } catch (err) {
    next(err);
  }
});

// Creates the payout RECORD (our ledger's intent to pay). This does not
// move any money yet — see /:id/disburse below for that.
router.post("/", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    const { merchantId, amountMinor, scheduledFor, notes } = req.body;
    if (!merchantId || !amountMinor) throw new ApiError(400, "MISSING_FIELDS", "merchantId and amountMinor are required.");

    const merchant = await getMerchantById(merchantId);
    if (!merchant) throw new ApiError(404, "NOT_FOUND", "Merchant not found.");

    const balance = await getMerchantBalanceMinor(merchantId);
    if (amountMinor > balance) throw new ApiError(400, "INSUFFICIENT_BALANCE", "Payout exceeds available balance.");

    const destinationType = merchant.settlement_momo_number ? "momo" : "bank";
    const destinationLabel = destinationType === "momo"
      ? `${merchant.settlement_momo_provider || "MoMo"} ••••${merchant.settlement_momo_number?.slice(-4)}`
      : `${merchant.settlement_bank_name || "Bank"} ••••${merchant.settlement_account_number?.slice(-4)}`;

    const reference = `payout_${crypto.randomBytes(10).toString("hex")}`;

    const payout = await createPayout({
      merchantId, amountMinor, destinationType, destinationLabel, scheduledFor, createdByUserId: req.user.userId, notes, reference,
    });

    await recordAudit({ merchantId, actorUserId: req.user.userId, action: "payout.created", entityType: "payout", entityId: payout.id, detail: { amountMinor } });

    res.status(201).json(payout);
  } catch (err) {
    next(err);
  }
});

// Actually moves the money via Paystack's Transfer API. Creates the
// merchant's Transfer Recipient the first time (cached on the merchant
// row afterwards). Responds with either the final status, or
// { otpRequired: true } if Paystack needs the admin to confirm with a
// one-time code sent to the account's registered phone/email.
router.post("/:id/disburse", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    // Atomically claim this payout before doing anything else — see the
    // comment on claimPayoutForDisbursement for why this has to be atomic
    // rather than a separate read-then-check.
    const payout = await claimPayoutForDisbursement(req.params.id);
    if (!payout) {
      const existing = await getPayoutById(req.params.id);
      if (!existing) throw new ApiError(404, "NOT_FOUND", "Payout not found.");
      throw new ApiError(409, "ALREADY_ACTIONED", `This payout is already ${existing.status}.`);
    }

    try {
      const merchant = await getMerchantById(payout.merchant_id);
      let recipientCode = merchant.paystack_recipient_code;

      if (!recipientCode) {
        const isMomo = payout.destination_type === "momo";
        if (isMomo && (!merchant.settlement_momo_number || !merchant.settlement_momo_bank_code)) {
          throw new ApiError(400, "MISSING_SETTLEMENT_DETAILS", "Merchant hasn't set a mobile money provider/number in their profile yet.");
        }
        if (!isMomo && (!merchant.settlement_account_number || !merchant.settlement_bank_code)) {
          throw new ApiError(400, "MISSING_SETTLEMENT_DETAILS", "Merchant hasn't set a bank account/bank code in their profile yet.");
        }

        const created = await paystack.createTransferRecipient({
          type: isMomo ? "mobile_money" : "ghipss",
          name: merchant.settlement_account_name || merchant.owner_full_name,
          accountNumber: isMomo ? merchant.settlement_momo_number : merchant.settlement_account_number,
          bankCode: isMomo ? merchant.settlement_momo_bank_code : merchant.settlement_bank_code,
        });
        recipientCode = created.recipientCode;
        await setPaystackRecipientCode(merchant.id, recipientCode);
      }

      const transfer = await paystack.initiateTransfer({
        amountMinor: payout.amount_minor,
        recipientCode,
        reason: `Nexus payout ${payout.reference}`,
        reference: payout.reference,
      });

      // Status is 'processing' either way now (set by the claim above) —
      // otp_required just gates whether /finalize needs to be called
      // before the transfer.success webhook can land. It must NEVER go
      // back to 'scheduled', or the "Pay now" button would reappear and a
      // second click would initiate a SECOND real transfer instead of
      // completing this one via OTP.
      const otpRequired = transfer.status === "otp";
      const updated = await markPayoutInitiated(payout.id, {
        transferCode: transfer.transferCode,
        otpRequired,
        status: "processing",
      });

      await recordAudit({
        merchantId: merchant.id, actorUserId: req.user.userId, action: "payout.disbursement_initiated",
        entityType: "payout", entityId: payout.id, detail: { otpRequired, transferStatus: transfer.status },
      });

      res.json({ payout: updated, otpRequired });
    } catch (err) {
      // We already claimed this payout (moved it off 'scheduled'), so on
      // failure it must be recorded clearly rather than left stuck in
      // limbo forever. Deliberately does NOT revert to 'scheduled' — that
      // would reopen the exact race this claim exists to prevent. Create
      // a fresh payout to retry, or use the manual status override if
      // you're certain it's safe.
      await updatePayoutStatus(payout.id, { status: "failed", notes: `Disbursement failed: ${err.message}` }).catch(() => {});
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

// If Paystack required an OTP, the admin submits it here to complete the
// transfer. This is a manual, human-in-the-loop step by design — Paystack
// only waives it if you request "Disable OTP" from their support team.
router.post("/:id/finalize", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    const { otp } = req.body;
    if (!otp) throw new ApiError(400, "MISSING_OTP", "otp is required.");

    const payout = await getPayoutById(req.params.id);
    if (!payout) throw new ApiError(404, "NOT_FOUND", "Payout not found.");
    if (!payout.otp_required || !payout.provider_transfer_code) {
      throw new ApiError(400, "NO_OTP_PENDING", "This payout isn't waiting on an OTP.");
    }

    const result = await paystack.finalizeTransfer({ transferCode: payout.provider_transfer_code, otp });
    const updated = await markPayoutInitiated(payout.id, {
      transferCode: payout.provider_transfer_code,
      otpRequired: false,
      status: result.status === "success" ? "processing" : "failed", // webhook confirms final 'paid'
    });

    await recordAudit({ merchantId: payout.merchant_id, actorUserId: req.user.userId, action: "payout.otp_finalized", entityType: "payout", entityId: payout.id });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Manual override — for recording a payout done outside Paystack (e.g. you
// wired the money directly) or marking one failed after investigation.
router.patch("/:id/status", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    const { status, notes } = req.body; // 'processing' | 'paid' | 'failed'
    const payout = await updatePayoutStatus(req.params.id, { status, notes });
    await recordAudit({ merchantId: payout.merchant_id, actorUserId: req.user.userId, action: `payout.${status}`, entityType: "payout", entityId: payout.id });
    res.json(payout);
  } catch (err) {
    next(err);
  }
});

export default router;
