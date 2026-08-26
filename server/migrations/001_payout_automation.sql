-- Migration: adds payout automation support (Paystack Transfer API).
-- Safe to run on a database that already has schema.sql applied — this
-- only ADDS columns, it doesn't touch existing data. Run this in the Neon
-- SQL Editor if you've already created your tables once.

ALTER TABLE merchants
  ADD COLUMN IF NOT EXISTS settlement_bank_code TEXT,
  ADD COLUMN IF NOT EXISTS settlement_momo_bank_code TEXT,
  ADD COLUMN IF NOT EXISTS paystack_recipient_code TEXT;

ALTER TABLE payouts
  ADD COLUMN IF NOT EXISTS reference TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS provider_transfer_code TEXT,
  ADD COLUMN IF NOT EXISTS otp_required BOOLEAN NOT NULL DEFAULT FALSE;
