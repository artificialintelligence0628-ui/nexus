-- Migration: adds password reset and email verification support.
-- Safe to run on a database that already has schema.sql applied.

CREATE TABLE IF NOT EXISTS auth_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose      TEXT NOT NULL, -- 'password_reset' | 'email_verification'
  token_hash   TEXT NOT NULL, -- bcrypt hash of the token — the raw token is
                               -- only ever in the emailed link, never stored
  expires_at   TIMESTAMPTZ NOT NULL,
  used_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id, purpose);
