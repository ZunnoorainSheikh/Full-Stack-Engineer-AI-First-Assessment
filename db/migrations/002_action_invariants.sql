ALTER TABLE escalations ADD COLUMN proposed_paid_cents integer CHECK(proposed_paid_cents >= 0);
-- Protect proposal identity and terminal decisions against accidental future writes.
CREATE FUNCTION enforce_escalation_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.request_id,NEW.customer_id,NEW.order_id,NEW.run_id,NEW.action,NEW.amount_cents,NEW.reason,NEW.created_at,NEW.proposed_paid_cents)
     IS DISTINCT FROM (OLD.request_id,OLD.customer_id,OLD.order_id,OLD.run_id,OLD.action,OLD.amount_cents,OLD.reason,OLD.created_at,OLD.proposed_paid_cents) THEN
    RAISE EXCEPTION 'Escalation proposal is immutable' USING ERRCODE='23514';
  END IF;
  IF OLD.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Escalation decision is terminal' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER escalation_transition BEFORE UPDATE ON escalations FOR EACH ROW EXECUTE FUNCTION enforce_escalation_transition();
-- Additional database backstop for duplicate cancellation audit records.
CREATE UNIQUE INDEX audit_one_cancellation_per_order ON audit_events(order_id) WHERE event_type='CANCELLATION_EXECUTED';
