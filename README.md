# Nexus — Payment Orchestration MVP (Ghana / Paystack)

## Stack
- **Frontend:** React 18 + Vite + Tailwind + lucide-react, single `client/src/api.js` for all API calls
- **Backend:** Node.js + Express (ESM), JWT auth + bcrypt, Multer → Cloudinary uploads, Resend email
- **DB:** PostgreSQL (Neon), ledger tables (`transactions`, `refunds`, `payouts`) are the source of truth
- **Payments:** Paystack, isolated behind `server/src/providers/paystack.js`

## Local setup

```bash
# 1. Install everything
npm run install:all

# 2. Configure environment
cp .env.example server/.env
cp .env.example client/.env   # Vite only reads VITE_ prefixed vars from this file
# Edit both with real values: DATABASE_URL, JWT_SECRET, PAYSTACK_SECRET_KEY,
# VITE_PAYSTACK_PUBLIC_KEY, CLOUDINARY_*, RESEND_API_KEY
# The server refuses to start if DATABASE_URL or JWT_SECRET are missing —
# that's intentional, see "Production hardening" below.

# 3. Create the schema on your Neon database
# Brand new database: run server/schema.sql (has everything, including
# payout automation and auth token tables).
# Already have the schema from before those features existed? Run the
# migrations in server/migrations/ in order instead — they only ADD
# columns/tables, your data is untouched.
psql "$DATABASE_URL" -f server/schema.sql

# 4. Seed an admin user (super_admin role)
npm run seed
# prints the generated email/password — log in with it and you'll land on
# Admin → Merchant Review, where you approve/reject merchants and (under
# Admin → Payouts) disburse real payouts via Paystack Transfers

# 5. Run both frontend and backend together
npm run dev:all
```

Frontend: http://localhost:5173 (proxies `/api` to the backend)
Backend: http://localhost:4000
Health check: http://localhost:4000/api/health

## Open in VS Code

Open the `nexus/` folder (the one containing this README) as your workspace root — `client/` and `server/` are both inside it.

## Paystack webhook (local testing)

Paystack needs a public URL to POST to. Use a tunnel (e.g. `ngrok http 4000`) and register
`https://<your-tunnel>.ngrok.io/api/webhooks/paystack` in the Paystack dashboard's webhook settings.
Set `APP_BASE_URL` to that same tunnel URL while testing the full checkout redirect flow.

## Deploying to Render

`render.yaml` is set up for a single web service that builds the client, then runs the Express
server, which serves the built frontend AND the API from one process/port. Push to a repo Render
watches, or `render blueprint launch` this repo. Set the `sync: false` env vars in the Render
dashboard before first deploy.

## What's built vs. what's a stub (read this before you show anyone a pilot merchant)

**Solid / usable now:**
- Merchant registration + login (JWT), onboarding form + document upload
- Admin UI for KYC review (Admin → Merchant Review) and payout disbursement (Admin → Payouts) —
  no more raw API calls needed for either
- Test/live API key issuance (key shown once, only a hash stored)
- `POST /api/transactions/initialize` + `GET /api/transactions/verify/:reference` — the whole public
  integration surface, backed by Paystack hosted checkout (card, mobile money, bank transfer)
- Transactions ledger, idempotent on `idempotency_key`, independent of Paystack's own dashboard
- Inbound Paystack webhook receiver (signature-verified, raw body) that re-verifies server-side
  rather than trusting the webhook payload directly
- Outbound webhook delivery to merchants: signed (HMAC-SHA512), retried with exponential backoff,
  delivery log + manual replay in the dashboard
- Full refunds, tied to the ledger and to Paystack's async refund endpoint
- **Real payouts** via Paystack Transfers — create a recipient, disburse, handle Paystack's OTP
  confirmation step if required, confirmed `paid` only once the `transfer.success` webhook lands
- **Password reset and email verification** — both flows are real (request → emailed single-use
  token → confirm), not stubs. If `RESEND_API_KEY` isn't set, the link is logged to the server
  console instead of emailed, so local dev works without a Resend account.
- Audit log for every money-movement action
- Automated test suite (`cd server && npm test`) — 53 tests covering initialize/verify/refund/webhook
  flows AND the full auth/password-reset/email-verification flow, against mocked Paystack + mocked
  DB — see "Running the test suite" below
- **Production hardening:** required env vars are validated at startup (fails fast with a clear
  message instead of booting with silently-broken config — this is exactly the bug that caused the
  early local-setup issues), `helmet` + `compression` on every response, tighter rate limits on
  auth endpoints specifically (login/register/password-reset — the ones brute-force attempts
  target), CORS restricted to `ALLOWED_ORIGINS` in production, graceful shutdown on SIGTERM/SIGINT
  (finishes in-flight requests, closes the DB pool cleanly), and the process no longer crashes on a
  transient database connection blip (a real bug caught and fixed while building this: an
  unhandled `pool.on('error')` event was taking the whole server down)

**Explicitly stubbed / needs you before go-live:**
- **Refund matching on the inbound `refund.processed` webhook is best-effort** — it doesn't yet look
  up the exact refund row by `provider_refund_id`, so reconcile refund status against
  `provider_events` if something looks off.
- **Compliance:** holding merchant funds even briefly before payout may touch licensing rules in
  Ghana depending on structure — flagged per your instructions, not decided here. Get this checked
  before real merchant funds move through the platform.
- **No error-tracking/monitoring service wired in** (e.g. Sentry) — if something breaks in
  production right now, you'll only know from the logs, not from an alert.
- **Rate limits are reasonable defaults, not load-tested** — tune the numbers in `src/index.js`
  once you know your real traffic pattern.
- **No dedicated refund-history view** — a refund shows as a "Refunded" label on the transaction
  it belongs to, but there's no standalone list of all refunds (the `GET /api/refunds` endpoint
  exists and works; nothing in the UI calls it yet).

## Bugs found and fixed in a full audit pass

After the MVP was functionally complete, every route/store/page was re-reviewed specifically for
correctness bugs (not missing features). Several real ones turned up — documented here since they're
exactly the kind of thing worth knowing about even after they're fixed:

- **The Paystack checkout callback page didn't exist.** The backend redirects customers to
  `/checkout/callback?reference=...` after they pay, but there was no frontend route for it — a
  customer who just successfully paid would get bounced through the SPA's catch-all straight to a
  login screen, with zero confirmation their payment worked. This is now `CheckoutCallback.jsx`, a
  public (unauthenticated) page that polls the transaction status and shows success/failure clearly.
- **Double-refund was possible**, including via a genuine race condition (two concurrent requests
  could both pass the "is this already refunded" check before either wrote to the database). Fixed
  with a partial unique index at the database level (`migrations/003_prevent_double_refund.sql`) —
  the only way to actually close a race condition, not just an application-level check.
- **Double-disbursement was possible for the same reason**, and worse: the code that intentionally
  kept a payout's status at `'scheduled'` while awaiting an OTP meant clicking "Pay now" again would
  initiate a **second real bank transfer** instead of completing the first one via OTP. Fixed with an
  atomic `UPDATE ... WHERE status = 'scheduled'` claim before any Paystack call happens — tested under
  actual concurrent requests to confirm the fix holds.
- **A suspended/rejected merchant's test API key kept working indefinitely** — only live-mode
  checked account status. Fixed.
- **Stale payout destination**: if a merchant changed their bank/MoMo details after their first
  payout, the cached Paystack "recipient" was never invalidated, so future payouts would silently
  keep going to the old account. Fixed.
- **Unhandled duplicate transaction reference** — reusing a `reference` without an idempotency key
  crashed with a raw, unhelpful database error instead of a clear one. Fixed.
- **An unhandled Postgres pool error could crash the entire server** on a transient network blip
  (found while testing the production-hardening changes, ironically). Fixed.

## Running the test suite

```bash
cd server
npm test
```

This runs against **mocked Paystack and mocked database stores** — no real Postgres or Paystack
account needed, and nothing here ever touches your real `.env` or makes a live API call. It covers
the money-critical paths specifically:

- **`test/unit/`** — pure logic: webhook signature verification (valid/tampered/missing), and
  mapping Paystack's raw failure codes to plain-language merchant-facing messages.
- **`test/integration/transactions.test.js`** — the initialize → verify flow: idempotency (a
  retried request with the same `idempotencyKey` never double-initializes with Paystack), ledger
  updates on success/failure, webhook dispatch firing only on a terminal status, and that the
  dashboard listing never leaks another merchant's transactions.
- **`test/integration/refunds.test.js`** — only successful transactions are refundable, refunds
  are merchant-scoped (can't refund someone else's transaction), and a Paystack failure marks the
  refund `failed` rather than silently losing it.
- **`test/integration/webhooks-inbound.test.js`** — the inbound Paystack webhook receiver: valid
  signatures are processed and re-verified server-side (never trusting the payload blindly),
  invalid signatures are rejected without touching the ledger, processing errors are logged rather
  than crashing the response, and `transfer.success`/`transfer.failed` correctly confirm or fail a
  payout.

**Not yet covered** (natural next additions): auth (`register`/`login`), API key issuance, the
payout disburse/finalize routes, and the webhook delivery retry worker. The mocking pattern used
here (`esmock` to swap out `store/*.js` and `providers/paystack.js`, `supertest` to hit the real
Express routes) extends directly to those.

