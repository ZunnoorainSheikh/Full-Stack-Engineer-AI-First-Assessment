-- One run per submitted request in this synchronous demo. Recovery never replays a mutation.
CREATE UNIQUE INDEX agent_runs_one_per_request ON agent_runs(request_id);
ALTER TABLE support_requests ADD COLUMN submission_key uuid;
CREATE UNIQUE INDEX requests_submission_key ON support_requests(customer_id,submission_key) WHERE submission_key IS NOT NULL;
