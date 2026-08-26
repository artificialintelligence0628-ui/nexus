import { test, describe } from "node:test";
import assert from "node:assert/strict";
import esmock from "esmock";
import request from "supertest";
import { buildTestApp } from "../helpers/testApp.js";
import { createFakeUsersStore } from "../helpers/fakeUsersStore.js";
import { createFakeAuthTokensStore } from "../helpers/fakeAuthTokensStore.js";

process.env.JWT_SECRET = "test-jwt-secret";

async function buildApp({ userSeed = [] } = {}) {
  const usersStore = createFakeUsersStore(userSeed);
  const tokensStore = createFakeAuthTokensStore();
  const merchants = [];
  const sentEmails = [];

  const router = await esmock("../../src/routes/auth.js", {
    "../../src/store/merchants.js": {
      createMerchant: async ({ businessName, businessType, contactEmail, contactPhone, ownerFullName }) => {
        const m = { id: `merchant_${merchants.length + 1}`, business_name: businessName, business_type: businessType, contact_email: contactEmail, contact_phone: contactPhone, owner_full_name: ownerFullName, status: "pending_review" };
        merchants.push(m);
        return m;
      },
    },
    "../../src/store/users.js": usersStore,
    "../../src/store/authTokens.js": tokensStore,
    "../../src/store/auditLog.js": { recordAudit: async () => {} },
    "../../src/utils/email.js": {
      sendEmail: async (opts) => { sentEmails.push(opts); },
      passwordResetEmailHtml: (url) => `reset:${url}`,
      verifyEmailHtml: (url) => `verify:${url}`,
    },
    "../../src/middleware/auth.js": {
      requireAuth: (req, res, next) => {
        const authHeader = req.headers.authorization || "";
        const userId = authHeader.replace("Bearer test-token-for-", "");
        if (!userId) return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "no token" } });
        req.user = { userId };
        next();
      },
    },
  });

  const app = buildTestApp(router.default);
  return { app, usersStore, tokensStore, sentEmails };
}

describe("POST /register + /login", () => {
  test("registers a new merchant + owner, rejects weak passwords, prevents duplicate emails", async () => {
    const { app } = await buildApp();

    const weak = await request(app).post("/register").send({
      businessName: "Biz", contactEmail: "a@b.com", ownerFullName: "Owner", password: "short",
    });
    assert.equal(weak.status, 400);
    assert.equal(weak.body.error.code, "WEAK_PASSWORD");

    const ok = await request(app).post("/register").send({
      businessName: "Biz", contactEmail: "a@b.com", ownerFullName: "Owner", password: "longenough123",
    });
    assert.equal(ok.status, 201);
    assert.ok(ok.body.token);

    const dupe = await request(app).post("/register").send({
      businessName: "Biz2", contactEmail: "a@b.com", ownerFullName: "Owner2", password: "longenough123",
    });
    assert.equal(dupe.status, 409);
    assert.equal(dupe.body.error.code, "EMAIL_TAKEN");
  });

  test("login rejects a wrong password without revealing whether the email exists", async () => {
    const { app } = await buildApp();
    await request(app).post("/register").send({
      businessName: "Biz", contactEmail: "real@b.com", ownerFullName: "Owner", password: "longenough123",
    });

    const wrongPassword = await request(app).post("/login").send({ email: "real@b.com", password: "nope12345" });
    const unknownEmail = await request(app).post("/login").send({ email: "ghost@b.com", password: "nope12345" });

    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownEmail.status, 401);
    assert.equal(wrongPassword.body.error.code, unknownEmail.body.error.code, "same error code either way — don't leak which emails are registered");
  });
});

describe("POST /request-password-reset + /reset-password", () => {
  test("full flow: request a reset, use the emailed token, log in with the new password", async () => {
    const { app, tokensStore, sentEmails } = await buildApp({
      userSeed: [{ id: "user_1", email: "merchant@b.com", password_hash: await (await import("bcryptjs")).default.hash("oldpassword1", 10), role: "owner", merchant_id: "merchant_1" }],
    });

    const reqRes = await request(app).post("/request-password-reset").send({ email: "merchant@b.com" });
    assert.equal(reqRes.status, 200);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, "merchant@b.com");

    const rawToken = tokensStore._lastTokenFor("user_1", "password_reset");
    const resetRes = await request(app).post("/reset-password").send({ userId: "user_1", token: rawToken, newPassword: "brandnewpassword1" });
    assert.equal(resetRes.status, 200);

    const loginOld = await request(app).post("/login").send({ email: "merchant@b.com", password: "oldpassword1" });
    assert.equal(loginOld.status, 401, "old password must no longer work");

    const loginNew = await request(app).post("/login").send({ email: "merchant@b.com", password: "brandnewpassword1" });
    assert.equal(loginNew.status, 200, "new password must work");
  });

  test("never reveals whether the email exists (same response either way)", async () => {
    const { app, sentEmails } = await buildApp();
    const res = await request(app).post("/request-password-reset").send({ email: "nobody@nowhere.com" });
    assert.equal(res.status, 200);
    assert.equal(sentEmails.length, 0, "no email is actually sent for an unknown address");
  });

  test("rejects a reset with an expired token", async () => {
    const { app, tokensStore } = await buildApp({
      userSeed: [{ id: "user_1", email: "merchant@b.com", password_hash: "irrelevant", role: "owner" }],
    });
    await request(app).post("/request-password-reset").send({ email: "merchant@b.com" });
    tokensStore._expireAllFor("user_1", "password_reset");
    const rawToken = tokensStore._lastTokenFor("user_1", "password_reset");

    const res = await request(app).post("/reset-password").send({ userId: "user_1", token: rawToken, newPassword: "brandnewpassword1" });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "INVALID_TOKEN");
  });

  test("a token can only be used once", async () => {
    const { app, tokensStore } = await buildApp({
      userSeed: [{ id: "user_1", email: "merchant@b.com", password_hash: "irrelevant", role: "owner" }],
    });
    await request(app).post("/request-password-reset").send({ email: "merchant@b.com" });
    const rawToken = tokensStore._lastTokenFor("user_1", "password_reset");

    const first = await request(app).post("/reset-password").send({ userId: "user_1", token: rawToken, newPassword: "brandnewpassword1" });
    const second = await request(app).post("/reset-password").send({ userId: "user_1", token: rawToken, newPassword: "anotherpassword2" });

    assert.equal(first.status, 200);
    assert.equal(second.status, 400, "replaying the same reset link must fail");
  });
});

describe("POST /request-email-verification + /verify-email", () => {
  test("full flow: request verification, confirm with the token", async () => {
    const { app, tokensStore } = await buildApp({
      userSeed: [{ id: "user_1", email: "merchant@b.com", password_hash: "irrelevant", role: "owner" }],
    });

    const reqRes = await request(app).post("/request-email-verification").set("Authorization", "Bearer test-token-for-user_1");
    assert.equal(reqRes.status, 200);

    const rawToken = tokensStore._lastTokenFor("user_1", "email_verification");
    const verifyRes = await request(app).post("/verify-email").send({ userId: "user_1", token: rawToken });
    assert.equal(verifyRes.status, 200);

    const meRes = await request(app).get("/me").set("Authorization", "Bearer test-token-for-user_1");
    assert.equal(meRes.body.emailVerified, true);
  });

  test("does nothing (no duplicate email) if already verified", async () => {
    const { app, sentEmails, usersStore } = await buildApp({
      userSeed: [{ id: "user_1", email: "merchant@b.com", password_hash: "irrelevant", role: "owner", email_verified_at: new Date().toISOString() }],
    });
    const res = await request(app).post("/request-email-verification").set("Authorization", "Bearer test-token-for-user_1");
    assert.equal(res.status, 200);
    assert.equal(sentEmails.length, 0);
  });
});
