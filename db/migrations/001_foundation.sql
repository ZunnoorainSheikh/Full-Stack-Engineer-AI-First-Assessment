CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL, email text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE CHECK (email = lower(email)),
  name text NOT NULL, password_hash text NOT NULL, role text NOT NULL CHECK (role IN ('CUSTOMER','REVIEWER')),
  customer_id uuid UNIQUE REFERENCES customers(id), active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'CUSTOMER') = (customer_id IS NOT NULL))
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);
CREATE TABLE orders (
  id bigint PRIMARY KEY CHECK(id > 0), customer_id uuid NOT NULL REFERENCES customers(id),
  description text NOT NULL, currency text NOT NULL DEFAULT 'USD' CHECK(currency = 'USD'),
  total_cents integer NOT NULL CHECK(total_cents > 0), paid_cents integer NOT NULL CHECK(paid_cents >= 0 AND paid_cents <= total_cents),
  status text NOT NULL CHECK(status IN ('UNSHIPPED','SHIPPED','DELIVERED','CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id,customer_id)
);
CREATE INDEX orders_customer_idx ON orders(customer_id,id);
CREATE TABLE support_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES customers(id),
  message text NOT NULL CHECK(length(btrim(message)) BETWEEN 1 AND 4000),
  status text NOT NULL DEFAULT 'RECEIVED' CHECK(status IN ('RECEIVED','PROCESSING','EXECUTED','ESCALATED','REJECTED','BLOCKED','FAILED')),
  decision_reason text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(id,customer_id)
);
CREATE INDEX requests_queue_idx ON support_requests(status,created_at DESC);
CREATE INDEX requests_customer_idx ON support_requests(customer_id,created_at DESC);
CREATE TABLE agent_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES support_requests(id),
  model text NOT NULL, status text NOT NULL CHECK(status IN ('RUNNING','COMPLETED','FAILED','INTERRUPTED')),
  final_outcome jsonb, error_code text, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  UNIQUE(id,request_id)
);
CREATE INDEX agent_runs_request_idx ON agent_runs(request_id,started_at);
CREATE TABLE tool_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), run_id uuid NOT NULL REFERENCES agent_runs(id),
  provider_call_id text NOT NULL, tool_name text NOT NULL, arguments jsonb NOT NULL,
  status text NOT NULL CHECK(status IN ('STARTED','SUCCEEDED','FAILED')), result jsonb, error_code text,
  started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, UNIQUE(run_id,provider_call_id)
);
CREATE INDEX tool_calls_run_idx ON tool_calls(run_id,started_at);
CREATE TABLE escalations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL UNIQUE,
  customer_id uuid NOT NULL, order_id bigint, run_id uuid,
  action text NOT NULL CHECK(action IN ('REFUND','CANCEL','INVESTIGATE','REPLACEMENT')),
  amount_cents integer CHECK(amount_cents > 0), reason text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','APPROVED','REJECTED','BLOCKED')),
  reviewer_id uuid REFERENCES users(id), decision_reason text, decided_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(request_id,customer_id) REFERENCES support_requests(id,customer_id),
  FOREIGN KEY(order_id,customer_id) REFERENCES orders(id,customer_id),
  FOREIGN KEY(run_id,request_id) REFERENCES agent_runs(id,request_id),
  CHECK ((action = 'REFUND' AND order_id IS NOT NULL AND amount_cents IS NOT NULL) OR (action = 'CANCEL' AND order_id IS NOT NULL AND amount_cents IS NULL) OR (action IN ('INVESTIGATE','REPLACEMENT') AND amount_cents IS NULL)),
  CHECK ((status = 'PENDING' AND reviewer_id IS NULL AND decided_at IS NULL) OR (status <> 'PENDING' AND reviewer_id IS NOT NULL AND decided_at IS NOT NULL)),
  UNIQUE(id,request_id)
);
CREATE INDEX escalations_queue_idx ON escalations(status,created_at);
CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id bigint NOT NULL UNIQUE,
  customer_id uuid NOT NULL, request_id uuid NOT NULL, escalation_id uuid, run_id uuid,
  amount_cents integer NOT NULL CHECK(amount_cents > 0), created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(order_id,customer_id) REFERENCES orders(id,customer_id),
  FOREIGN KEY(request_id,customer_id) REFERENCES support_requests(id,customer_id),
  FOREIGN KEY(escalation_id,request_id) REFERENCES escalations(id,request_id),
  FOREIGN KEY(run_id,request_id) REFERENCES agent_runs(id,request_id)
);
CREATE TABLE audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, request_id uuid REFERENCES support_requests(id),
  order_id bigint REFERENCES orders(id), actor_user_id uuid REFERENCES users(id), run_id uuid REFERENCES agent_runs(id),
  event_type text NOT NULL, details jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_request_idx ON audit_events(request_id,created_at,id);
