import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { ApiError } from "../middleware/errorHandler.js";
import * as paystack from "../providers/paystack.js";

const router = Router();

// Returns Paystack's live list of Ghanaian banks or mobile money providers,
// used to populate the settlement-details dropdowns in onboarding. We
// fetch this live rather than hardcoding codes, since Paystack owns and
// can change these at any time.
router.get("/banks", requireAuth, async (req, res, next) => {
  try {
    const type = req.query.type === "mobile_money" ? "mobile_money" : "ghipss";
    const banks = await paystack.listBanks({ type });
    res.json(banks);
  } catch (err) {
    next(new ApiError(502, "PROVIDER_ERROR", "Could not fetch bank list from Paystack right now."));
  }
});

export default router;
