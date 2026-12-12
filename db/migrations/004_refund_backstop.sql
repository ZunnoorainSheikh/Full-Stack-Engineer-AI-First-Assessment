-- Defense in depth: even a future code path that skips domain validation cannot
-- insert a refund above the current payment. Lock the same order row as actions.ts.
CREATE FUNCTION enforce_refund_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE paid integer;
BEGIN
  SELECT paid_cents INTO paid FROM orders WHERE id=NEW.order_id AND customer_id=NEW.customer_id FOR UPDATE;
  -- Let the ownership FK report missing/foreign order references.
  IF FOUND AND NEW.amount_cents > paid THEN
    RAISE EXCEPTION 'Refund exceeds recorded payment' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER refund_payment_guard BEFORE INSERT ON refunds FOR EACH ROW EXECUTE FUNCTION enforce_refund_payment();
-- Refund rows represent completed simulated financial effects, not editable drafts.
CREATE FUNCTION reject_refund_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Refund ledger entries are immutable' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER refund_immutable BEFORE UPDATE ON refunds FOR EACH ROW EXECUTE FUNCTION reject_refund_update();
