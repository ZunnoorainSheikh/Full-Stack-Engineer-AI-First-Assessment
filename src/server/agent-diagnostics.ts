/** Safe structured diagnostics: never log raw provider messages, headers, keys, or customer data. */
const knownCodes = new Set([
  'OPENAI_NOT_CONFIGURED', 'EMPTY_MODEL_RESPONSE', 'UNSUPPORTED_TOOL_TYPE', 'TIME_BUDGET',
  'RUN_TERMINAL', 'CALL_IN_PROGRESS', 'NOT_FOUND', 'KEY_CONFLICT', 'RATE_LIMIT',
  'invalid_api_key', 'insufficient_quota', 'rate_limit_exceeded', 'model_not_found',
  'unsupported_parameter', 'unsupported_value', 'invalid_value', 'invalid_request_error',
  'context_length_exceeded', 'server_error', 'permission_denied', 'invalid_json',
  'billing_hard_limit_reached', 'account_deactivated', 'invalid_model', 'invalid_parameter',
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH',
  'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_SOCKET',
  'CERT_HAS_EXPIRED', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN',
  '23505', '23514', '23503', '22P02', '55P03', '40P01', '40001', '57014', '42P01', '42703',
]);
const knownTypes = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError',
  'AgentError', 'APIError', 'APIConnectionError', 'APIConnectionTimeoutError', 'APIUserAbortError',
  'BadRequestError', 'AuthenticationError', 'PermissionDeniedError', 'NotFoundError',
  'ConflictError', 'UnprocessableEntityError', 'RateLimitError', 'InternalServerError', 'DatabaseError']);
const knownParams = new Set(['model','messages','tools','tool_choice','parallel_tool_calls','reasoning_effort',
  'max_completion_tokens','store','temperature','top_p','tools[0].function.parameters']);
function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {};
}
function known(value: unknown, allowed: Set<string>): string | undefined {
  return typeof value === 'string' && allowed.has(value) ? value : undefined;
}
export function agentErrorDetails(error: unknown) {
  const e = object(error), body = object(e.error), cause = object(e.cause), nested = object(cause.cause);
  const status = typeof e.status === 'number' && Number.isInteger(e.status) && e.status >= 100 && e.status <= 599 ? e.status : undefined;
  const requestId = [e.requestID,e.request_id].find(v => typeof v === 'string' && /^req_[a-zA-Z0-9_-]{1,100}$/.test(v));
  return {
    type: (error instanceof Error ? known(error.constructor.name, knownTypes) : undefined) ??
      known(e.name, knownTypes) ?? 'UnknownError',
    status,
    code: known(e.code, knownCodes) ?? known(body.code, knownCodes) ?? known(e.message, knownCodes),
    providerType: known(body.type ?? e.type, new Set(['invalid_request_error','insufficient_quota','server_error','authentication_error','rate_limit_error','permission_error'])),
    param: known(e.param ?? body.param, knownParams),
    causeCode: known(cause.code, knownCodes) ?? known(nested.code, knownCodes),
    requestId,
  };
}
