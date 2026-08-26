// Fails loudly and immediately if required configuration is missing,
// rather than booting "successfully" and then failing confusingly on the
// first request that needs the missing value (which is exactly what
// happened during local setup — DATABASE_URL silently undefined, falling
// back to a localhost connection nobody was expecting).

const REQUIRED_ALWAYS = ["DATABASE_URL", "JWT_SECRET"];

// Only hard-required once you're actually taking real payments — a fresh
// local dev setup shouldn't be forced to have live Paystack keys before
// npm run dev even boots.
const REQUIRED_IN_PRODUCTION = ["PAYSTACK_SECRET_KEY", "APP_BASE_URL"];

export function validateEnv() {
  const missing = REQUIRED_ALWAYS.filter((key) => !process.env[key]);
  if (process.env.NODE_ENV === "production") {
    missing.push(...REQUIRED_IN_PRODUCTION.filter((key) => !process.env[key]));
  }

  if (missing.length > 0) {
    console.error("\n[startup] Refusing to start — missing required environment variable(s):");
    for (const key of missing) console.error(`  - ${key}`);
    console.error("\nCheck server/.env against server/.env.example, then try again.\n");
    process.exit(1);
  }

  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length < 16) {
    console.warn("[startup] WARNING: JWT_SECRET is short — use a long random string in production.");
  }
}
