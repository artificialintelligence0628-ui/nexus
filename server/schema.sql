-- Nexus schema
-- Design principle: the ledger tables (transactions, refunds, payouts) are
-- the source of truth. Paystack is reconciled AGAINST this data, never
-- trusted blindly as the record of what happened.

CREATE EXTENSION IF NOT EXISTS "pgcrypto"; -- for gen_random_uuid()

-- ── Merchants & Users ───────────────────────────────────────────────────

CREATE TYPE merchant_status AS ENUM ('pending_review', 'active', 'suspended', 'rejected');
CREATE TYPE user_role AS ENUM ('owner', 'admin_staff', 'super_admin');

CREATE TABLE merchants (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name       TEXT NOT NULL,
  business_type       TEXT,
  contact_email       TEXT NOT NULL,
  contact_phone       TEXT,
  owner_full_name     TEXT NOT NULL,
  owner_id_type       TEXT,
  owner_id_number     TEXT,
  settlement_bank_name    TEXT,
  settlement_account_number TEXT,
  settlement_account_name  TEXT,
  settlement_momo_provider TEXT,
  settlement_momo_number   TEXT,
  settlement_bank_code     TEXT, -- Paystack GHIPSS bank code, from GET /bank?currency=GHS&type=ghipss
  settlement_momo_bank_code TEXT, -- Paystack mobile money provider code, from type=mobile_money
  paystack_recipient_code  TEXT, -- created once via /transferrecipient, reused for every payout
  agreement_accepted_at  TIMESTAMPTZ,
  status              merchant_status NOT NULL DEFAULT 'pending_review',
  status_note         TEXT, -- reason for rejection/suspension, reviewer notes
  is_live_enabled     BOOLEAN NOT NULL DEFAULT FALSE, -- flipped on manual approval
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id       UUID REFERENCES merchants(id) ON DELETE CASCADE, -- NULL for super_admin
  email             TEXT NOT NULL UNIQUE,
  password_hash     TEXT NOT NULL,
  full_name         TEXT,
  role              user_role NOT NULL DEFAULT 'owner',
  email_verified_at TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_users_merchant ON users(merchant_id);

-- ── KYC documents (uploaded via Multer -> Cloudinary) ──────────────────

CREATE TABLE kyc_documents (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  doc_type      TEXT NOT NULL, -- e.g. 'business_registration', 'owner_id', 'proof_of_address'
  file_url      TEXT NOT NULL, -- Cloudinary secure_url
  uploaded_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── API keys (test/live separation) ────────────────────────────────────

CREATE TYPE api_key_mode AS ENUM ('test', 'live');

CREATE TABLE api_keys (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id    UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  mode           api_key_mode NOT NULL,
  key_prefix     TEXT NOT NULL,       -- shown in dashboard, e.g. pl_test_ab12
  key_hash       TEXT NOT NULL,       -- bcrypt hash of full secret key
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  last_used_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at     TIMESTAMPTZ
);

CREATE INDEX idx_api_keys_merchant ON api_keys(merchant_id);

-- ── Transactions (ledger source of truth) ──────────────────────────────

CREATE TYPE transaction_status AS ENUM ('pending', 'success', 'failed', 'abandoned');
CREATE TYPE payment_channel AS ENUM ('card', 'mobile_money', 'bank_transfer');
CREATE TYPE txn_mode AS ENUM ('test', 'live');

CREATE TABLE transactions (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id         UUID NOT NULL REFERENCES merchants(id),
  mode                txn_mode NOT NULL DEFAULT 'test',
  reference           TEXT NOT NULL UNIQUE, -- our reference, sent to Paystack
  provider            TEXT NOT NULL DEFAULT 'paystack',
  provider_reference  TEXT,                  -- Paystack's reference/id once known
  amount_minor        BIGINT NOT NULL,       -- amount in pesewas (minor unit)
  currency            TEXT NOT NULL DEFAULT 'GHS',
  status              transaction_status NOT NULL DEFAULT 'pending',
  channel             payment_channel,
  customer_email      TEXT,
  customer_reference  TEXT, -- merchant-supplied metadata reference
  failure_reason      TEXT, -- plain-language, translated from provider code
  provider_raw_status TEXT, -- raw provider status/code, kept for debugging
  idempotency_key     TEXT UNIQUE,           -- prevents double-initialization
  verified_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_txn_merchant ON transactions(merchant_id, created_at DESC);
CREATE INDEX idx_txn_status ON transactions(status);
CREATE INDEX idx_txn_provider_ref ON transactions(provider_reference);

-- ── Refunds ─────────────────────────────────────────────────────────────

CREATE TYPE refund_status AS ENUM ('pending', 'processed', 'failed');

CREATE TABLE refunds (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id      UUID NOT NULL REFERENCES transactions(id),
  merchant_id         UUID NOT NULL REFERENCES merchants(id),
  amount_minor        BIGINT NOT NULL,
  status              refund_status NOT NULL DEFAULT 'pending',
  provider_refund_id  TEXT,
  reason              TEXT,
  initiated_by_user_id UUID REFERENCES users(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at        TIMESTAMPTZ
);

CREATE INDEX idx_refunds_merchant ON refunds(merchant_id, created_at DESC);

-- Only one non-failed refund can exist per transaction at a time. This is
-- the actual safety net against double-refunding (a double-click, a
-- retried request, or two concurrent requests) — an application-level
-- check alone has a race window; only a DB constraint closes it completely.
CREATE UNIQUE INDEX idx_one_active_refund_per_txn ON refunds(transaction_id) WHERE status IN ('pending', 'processed');

-- ── Payouts (settlement to merchant bank/MoMo) ─────────────────────────

CREATE TYPE payout_status AS ENUM ('scheduled', 'processing', 'paid', 'failed');

CREATE TABLE payouts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id       UUID NOT NULL REFERENCES merchants(id),
  amount_minor      BIGINT NOT NULL,
  currency          TEXT NOT NULL DEFAULT 'GHS',
  status            payout_status NOT NULL DEFAULT 'scheduled',
  destination_type  TEXT, -- 'bank' | 'momo'
  destination_label TEXT, -- e.g. masked account number, for display
  scheduled_for     DATE,
  paid_at           TIMESTAMPTZ,
  notes             TEXT, -- audit trail, e.g. manual override reason
  reference         TEXT UNIQUE, -- our reference sent to Paystack's Transfer API, for idempotency
  provider_transfer_code TEXT, -- Paystack transfer_code, needed to finalize an OTP-gated transfer
  otp_required      BOOLEAN NOT NULL DEFAULT FALSE, -- true while awaiting admin to enter the OTP Paystack sent
  created_by_user_id UUID REFERENCES users(id), -- NULL if system-scheduled
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_payouts_merchant ON payouts(merchant_id, created_at DESC);

-- ── Webhooks (outbound, to merchants) ──────────────────────────────────

CREATE TYPE webhook_delivery_status AS ENUM ('pending', 'delivered', 'failed', 'exhausted');

CREATE TABLE webhook_endpoints (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  url           TEXT NOT NULL,
  secret        TEXT NOT NULL, -- used to sign payloads (HMAC-SHA512)
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE webhook_deliveries (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_endpoint_id UUID NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  transaction_id    UUID REFERENCES transactions(id),
  event_type        TEXT NOT NULL, -- e.g. 'charge.success', 'refund.processed'
  payload           JSONB NOT NULL,
  status            webhook_delivery_status NOT NULL DEFAULT 'pending',
  attempt_count     INT NOT NULL DEFAULT 0,
  last_attempted_at TIMESTAMPTZ,
  next_attempt_at   TIMESTAMPTZ,
  response_status   INT,
  response_body     TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_webhook_deliveries_pending ON webhook_deliveries(status, next_attempt_at);

-- ── Inbound provider events (raw Paystack webhook log, for audit/replay) ─

CREATE TABLE provider_events (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider          TEXT NOT NULL DEFAULT 'paystack',
  event_type        TEXT,
  signature_valid   BOOLEAN NOT NULL,
  raw_payload       JSONB NOT NULL,
  processed_at      TIMESTAMPTZ,
  processing_error  TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── Money-movement audit log (charges, refunds, payouts — compliance trail)

CREATE TABLE audit_log (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id   UUID REFERENCES merchants(id),
  actor_user_id UUID REFERENCES users(id), -- NULL if system/webhook actor
  action        TEXT NOT NULL, -- e.g. 'transaction.verified', 'refund.initiated'
  entity_type   TEXT NOT NULL, -- 'transaction' | 'refund' | 'payout' | 'merchant'
  entity_id     UUID,
  detail        JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_merchant ON audit_log(merchant_id, created_at DESC);

-- ── Auth tokens (password reset, email verification) ───────────────────

CREATE TABLE auth_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose      TEXT NOT NULL, -- 'password_reset' | 'email_verification'
  token_hash   TEXT NOT NULL, -- bcrypt hash of the token — the raw token is
                               -- only ever in the emailed link, never stored
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_auth_tokens_user ON auth_tokens(user_id, purpose);
