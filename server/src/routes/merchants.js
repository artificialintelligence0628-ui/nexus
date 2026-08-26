import { Router } from "express";
import multer from "multer";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import {
  getMerchantById,
  updateMerchantKyc,
  setMerchantReviewStatus,
  listMerchantsForReview,
  addKycDocument,
  getKycDocuments,
  listAllMerchants,
  clearPaystackRecipient,
} from "../store/merchants.js";
import { uploadBuffer } from "../utils/cloudinary.js";
import { recordAudit } from "../store/auditLog.js";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// Current merchant's own profile
router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const merchant = await getMerchantById(req.user.merchantId);
    if (!merchant) throw new ApiError(404, "NOT_FOUND", "Merchant not found.");
    res.json(merchant);
  } catch (err) {
    next(err);
  }
});

// Submit/update KYC settlement + agreement details
router.patch("/me/kyc", requireAuth, async (req, res, next) => {
  try {
    // If any settlement-destination field changed, the cached Paystack
    // recipient (if one exists from a prior payout) now points at the OLD
    // bank/MoMo details. Clear it BEFORE the update so the row we return
    // reflects the cleared state, and so the next payout creates a fresh
    // recipient against the new details — otherwise money would silently
    // keep going to the account the merchant just moved away from.
    const settlementFieldsChanged = [
      "settlementBankCode", "settlementAccountNumber",
      "settlementMomoBankCode", "settlementMomoNumber",
    ].some((field) => field in req.body);
    if (settlementFieldsChanged) {
      await clearPaystackRecipient(req.user.merchantId);
    }

    const updated = await updateMerchantKyc(req.user.merchantId, req.body);
    await recordAudit({ merchantId: req.user.merchantId, actorUserId: req.user.userId, action: "merchant.kyc_updated", entityType: "merchant", entityId: req.user.merchantId });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Upload a single KYC document (business registration, owner ID, etc.)
router.post("/me/kyc/documents", requireAuth, upload.single("file"), async (req, res, next) => {
  try {
    if (!req.file) throw new ApiError(400, "MISSING_FILE", "No file uploaded.");
    const { docType } = req.body;
    if (!docType) throw new ApiError(400, "MISSING_DOC_TYPE", "docType is required.");

    const result = await uploadBuffer(req.file.buffer, { folder: `nexus/kyc/${req.user.merchantId}` });
    const doc = await addKycDocument(req.user.merchantId, docType, result.secure_url);
    res.status(201).json(doc);
  } catch (err) {
    next(err);
  }
});

// ── Admin-only manual review endpoints ─────────────────────────────────

router.get("/review-queue", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    res.json(await listMerchantsForReview());
  } catch (err) {
    next(err);
  }
});

// Admin directory of ALL merchants, optionally filtered by status
// (?status=active|pending_review|suspended|rejected). Placed before the
// "/:id" route below so this literal path is never swallowed by it.
router.get("/all", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    res.json(await listAllMerchants({ status: req.query.status }));
  } catch (err) {
    next(err);
  }
});

// Admin: single merchant's full profile + KYC documents, for the review screen.
router.get("/:id", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    const merchant = await getMerchantById(req.params.id);
    if (!merchant) throw new ApiError(404, "NOT_FOUND", "Merchant not found.");
    const documents = await getKycDocuments(req.params.id);
    res.json({ ...merchant, documents });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/review", requireAuth, requireRole("super_admin"), async (req, res, next) => {
  try {
    const { decision, note } = req.body; // decision: 'active' | 'rejected'
    if (!["active", "rejected"].includes(decision)) {
      throw new ApiError(400, "INVALID_DECISION", "decision must be 'active' or 'rejected'.");
    }
    const merchant = await setMerchantReviewStatus(req.params.id, {
      status: decision,
      statusNote: note,
      isLiveEnabled: decision === "active",
    });
    await recordAudit({ merchantId: merchant.id, actorUserId: req.user.userId, action: `merchant.${decision}`, entityType: "merchant", entityId: merchant.id, detail: { note } });
    res.json(merchant);
  } catch (err) {
    next(err);
  }
});

export default router;
