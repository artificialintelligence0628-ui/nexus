import crypto from "node:crypto";

// Mirrors real behavior closely enough to test the routes: single-use,
// expiring, purpose-scoped tokens. Uses plain equality instead of bcrypt
// since these are throwaway test fixtures, not real secrets.
export function createFakeAuthTokensStore() {
  const tokens = [];
  return {
    async createAuthToken(userId, purpose) {
      const rawToken = crypto.randomBytes(8).toString("hex");
      const ttlMinutes = purpose === "password_reset" ? 30 : 60 * 24;
      tokens.push({
        userId, purpose, rawToken,
        expiresAt: new Date(Date.now() + ttlMinutes * 60 * 1000),
        usedAt: null,
      });
      return rawToken;
    },
    async consumeAuthToken(userId, purpose, rawToken) {
      const match = tokens.find(
        (t) => t.userId === userId && t.purpose === purpose && t.rawToken === rawToken && !t.usedAt && t.expiresAt > new Date()
      );
      if (!match) return false;
      match.usedAt = new Date();
      return true;
    },
    // Test-only: lets a test "intercept" the raw token the route generated,
    // the same way reading it out of a sent email would in real life.
    _lastTokenFor(userId, purpose) {
      return [...tokens].reverse().find((t) => t.userId === userId && t.purpose === purpose)?.rawToken;
    },
    _expireAllFor(userId, purpose) {
      tokens.filter((t) => t.userId === userId && t.purpose === purpose).forEach((t) => { t.expiresAt = new Date(0); });
    },
  };
}
