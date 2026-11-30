-- Stripe billing: which Stripe customer each client is, when we last copied
-- their invoices, and which invoices came from Stripe.
ALTER TABLE clients ADD COLUMN stripe_customer TEXT;
ALTER TABLE clients ADD COLUMN stripe_synced_at INTEGER;
ALTER TABLE invoices ADD COLUMN stripe_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_stripe ON clients(stripe_customer) WHERE stripe_customer IS NOT NULL;
