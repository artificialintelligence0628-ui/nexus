-- Migration: prevents refunding the same transaction more than once.
-- Safe to run on a database that already has schema.sql applied.
--
-- IMPORTANT: if you already have duplicate active refunds for the same
-- transaction in your data (unlikely on a fresh MVP, but check), this
-- index creation will fail. Run this first to check:
--
--   SELECT transaction_id, count(*) FROM refunds
--   WHERE status IN ('pending', 'processed')
--   GROUP BY transaction_id HAVING count(*) > 1;
--
-- If that returns any rows, resolve them (cancel/mark one 'failed') before
-- running the CREATE UNIQUE INDEX below.

CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_refund_per_txn
  ON refunds(transaction_id) WHERE status IN ('pending', 'processed');
