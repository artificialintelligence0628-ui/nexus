import { ApiError } from "./errorHandler.js";
import { findMerchantByApiKey } from "../store/apiKeys.js";
import { getMerchantById } from "../store/merchants.js";

// Authenticates requests to the PUBLIC integration API (initialize/verify)
// using a merchant's own test/live API key — distinct from the dashboard's
// JWT session auth. Sets req.merchant and req.txnMode ('test' | 'live').
export async function requireApiKey(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const key = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!key || !key.startsWith("nx_")) {
      throw new ApiError(401, "UNAUTHORIZED", "Missing or malformed API key.");
    }
    const keyRecord = await findMerchantByApiKey(key);
    if (!keyRecord) throw new ApiError(401, "UNAUTHORIZED", "Invalid or revoked API key.");

    const merchant = await getMerchantById(keyRecord.merchant_id);
    if (!merchant) throw new ApiError(401, "UNAUTHORIZED", "Merchant not found for this key.");

    // A suspended/rejected merchant shouldn't be able to use ANY key, not
    // just live ones — if you suspended them (e.g. for fraud), their test
    // key working indefinitely defeats the point of suspending them.
    if (["suspended", "rejected"].includes(merchant.status)) {
      throw new ApiError(403, "MERCHANT_SUSPENDED", "This merchant account is not currently able to process transactions.");
    }

    if (keyRecord.mode === "live" && !merchant.is_live_enabled) {
      throw new ApiError(403, "LIVE_NOT_ENABLED", "This merchant is not yet approved for live payments.");
    }

    req.merchant = merchant;
    req.txnMode = keyRecord.mode;
    next();
  } catch (err) {
    next(err);
  }
}
