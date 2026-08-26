import { Router } from "express";
import bcrypt from "bcryptjs";
import { ApiError } from "../middleware/errorHandler.js";
import { requireAuth } from "../middleware/auth.js";
import { signToken } from "../utils/jwt.js";
import { createMerchant } from "../store/merchants.js";
import { createUser, getUserByEmail, getUserById, updatePasswordHash, markEmailVerified } from "../store/users.js";
import { createAuthToken, consumeAuthToken } from "../store/authTokens.js";
import { recordAudit } from "../store/auditLog.js";
import { sendEmail, passwordResetEmailHtml, verifyEmailHtml } from "../utils/email.js";

const router = Router();

// Registers a new merchant business AND its first owner user in one step.
// The merchant starts in 'pending_review' — see merchants.js routes for the
// manual review flow.
router.post("/register", async (req, res, next) => {
  try {
    const { businessName, businessType, contactEmail, contactPhone, ownerFullName, password } = req.body;
    if (!businessName || !contactEmail || !ownerFullName || !password) {
      throw new ApiError(400, "MISSING_FIELDS", "businessName, contactEmail, ownerFullName and password are required.");
    }
    if (password.length < 8) {
      throw new ApiError(400, "WEAK_PASSWORD", "Password must be at least 8 characters.");
    }
    const existing = await getUserByEmail(contactEmail);
    if (existing) {
      throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.");
    }

    const merchant = await createMerchant({ businessName, businessType, contactEmail, contactPhone, ownerFullName });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await createUser({ merchantId: merchant.id, email: contactEmail, passwordHash, fullName: ownerFullName, role: "owner" });

    await recordAudit({ merchantId: merchant.id, actorUserId: user.id, action: "merchant.registered", entityType: "merchant", entityId: merchant.id });

    const token = signToken({ userId: user.id, merchantId: merchant.id, role: user.role });
    res.status(201).json({
      token,
      user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role },
      merchant: { id: merchant.id, businessName: merchant.business_name, status: merchant.status },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) throw new ApiError(400, "MISSING_FIELDS", "email and password are required.");

    const user = await getUserByEmail(email);
    if (!user) throw new ApiError(401, "INVALID_CREDENTIALS", "Incorrect email or password.");

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) throw new ApiError(401, "INVALID_CREDENTIALS", "Incorrect email or password.");

    const token = signToken({ userId: user.id, merchantId: user.merchant_id, role: user.role });
    res.json({
      token,
      user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role, merchantId: user.merchant_id },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await getUserById(req.user.userId);
    if (!user) throw new ApiError(404, "NOT_FOUND", "User not found.");
    res.json({ id: user.id, email: user.email, fullName: user.full_name, role: user.role, merchantId: user.merchant_id, emailVerified: !!user.email_verified_at });
  } catch (err) {
    next(err);
  }
});

// ── Password reset ───────────────────────────────────────────────────────
// Deliberately returns the SAME success response whether or not the email
// exists — never let this endpoint be used to enumerate registered emails.

router.post("/request-password-reset", async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) throw new ApiError(400, "MISSING_FIELDS", "email is required.");

    const user = await getUserByEmail(email);
    if (user) {
      const rawToken = await createAuthToken(user.id, "password_reset");
      const resetUrl = `${process.env.APP_BASE_URL}/reset-password?uid=${user.id}&token=${rawToken}`;
      await sendEmail({ to: user.email, subject: "Reset your Nexus password", html: passwordResetEmailHtml(resetUrl) });
      if (process.env.NODE_ENV !== "production") {
        console.log(`[password-reset] (dev only) reset link for ${user.email}: ${resetUrl}`);
      }
    }

    res.json({ message: "If an account exists for that email, a reset link has been sent." });
  } catch (err) {
    next(err);
  }
});

router.post("/reset-password", async (req, res, next) => {
  try {
    const { userId, token, newPassword } = req.body;
    if (!userId || !token || !newPassword) {
      throw new ApiError(400, "MISSING_FIELDS", "userId, token and newPassword are required.");
    }
    if (newPassword.length < 8) throw new ApiError(400, "WEAK_PASSWORD", "Password must be at least 8 characters.");

    const valid = await consumeAuthToken(userId, "password_reset", token);
    if (!valid) throw new ApiError(400, "INVALID_TOKEN", "This reset link is invalid or has expired. Request a new one.");

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await updatePasswordHash(userId, passwordHash);
    await recordAudit({ actorUserId: userId, action: "user.password_reset", entityType: "user", entityId: userId });

    res.json({ message: "Password updated. You can now log in with your new password." });
  } catch (err) {
    next(err);
  }
});

// ── Email verification ───────────────────────────────────────────────────

router.post("/request-email-verification", requireAuth, async (req, res, next) => {
  try {
    const user = await getUserById(req.user.userId);
    if (!user) throw new ApiError(404, "NOT_FOUND", "User not found.");
    if (user.email_verified_at) return res.json({ message: "Email already verified." });

    const rawToken = await createAuthToken(user.id, "email_verification");
    const verifyUrl = `${process.env.APP_BASE_URL}/verify-email?uid=${user.id}&token=${rawToken}`;
    await sendEmail({ to: user.email, subject: "Verify your Nexus email", html: verifyEmailHtml(verifyUrl) });
    if (process.env.NODE_ENV !== "production") {
      console.log(`[email-verification] (dev only) verify link for ${user.email}: ${verifyUrl}`);
    }

    res.json({ message: "Verification email sent." });
  } catch (err) {
    next(err);
  }
});

router.post("/verify-email", async (req, res, next) => {
  try {
    const { userId, token } = req.body;
    if (!userId || !token) throw new ApiError(400, "MISSING_FIELDS", "userId and token are required.");

    const valid = await consumeAuthToken(userId, "email_verification", token);
    if (!valid) throw new ApiError(400, "INVALID_TOKEN", "This verification link is invalid or has expired.");

    await markEmailVerified(userId);
    await recordAudit({ actorUserId: userId, action: "user.email_verified", entityType: "user", entityId: userId });

    res.json({ message: "Email verified." });
  } catch (err) {
    next(err);
  }
});

export default router;
