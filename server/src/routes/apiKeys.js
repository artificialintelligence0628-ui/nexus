import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import { generateApiKey, listApiKeysForMerchant, revokeApiKey } from "../store/apiKeys.js";
import { getMerchantById } from "../store/merchants.js";
import { recordAudit } from "../store/auditLog.js";

const router = Router();

router.get("/", requireAuth, async (req, res, next) => {
  try {
    res.json(await listApiKeysForMerchant(req.user.merchantId));
  } catch (err) {
    next(err);
  }
});

router.post("/", requireAuth, async (req, res, next) => {
  try {
    const { mode } = req.body; // 'test' | 'live'
    if (!["test", "live"].includes(mode)) throw new ApiError(400, "INVALID_MODE", "mode must be 'test' or 'live'.");

    if (mode === "live") {
      const merchant = await getMerchantById(req.user.merchantId);
      if (!merchant.is_live_enabled) {
        throw new ApiError(403, "LIVE_NOT_ENABLED", "Your account isn't approved for live keys yet — you'll be notified once review is complete.");
      }
    }

    const { record, fullKey } = await generateApiKey(req.user.merchantId, mode);
    await recordAudit({ merchantId: req.user.merchantId, actorUserId: req.user.userId, action: "api_key.created", entityType: "api_key", entityId: record.id, detail: { mode } });

    // fullKey is only ever shown here, once — the DB only ever stores its hash.
    res.status(201).json({ ...record, fullKey });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", requireAuth, async (req, res, next) => {
  try {
    const revoked = await revokeApiKey(req.params.id, req.user.merchantId);
    if (!revoked) throw new ApiError(404, "NOT_FOUND", "API key not found.");
    await recordAudit({ merchantId: req.user.merchantId, actorUserId: req.user.userId, action: "api_key.revoked", entityType: "api_key", entityId: revoked.id });
    res.json(revoked);
  } catch (err) {
    next(err);
  }
});

export default router;
