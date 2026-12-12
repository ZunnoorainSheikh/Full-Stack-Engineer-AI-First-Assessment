import { describe, expect, it } from 'vitest';
import { agentErrorDetails } from '../src/server/agent-diagnostics';

describe('agent diagnostics', () => {
  it('preserves known API status, code, parameter and request ID', () => {
    const error = Object.assign(new Error('untrusted error body'), { status: 400, code: 'unsupported_parameter', param: 'reasoning_effort', requestID: 'req_example' });
    expect(agentErrorDetails(error)).toMatchObject({ type: 'Error', status: 400, code: 'unsupported_parameter', param: 'reasoning_effort', requestId: 'req_example' });
  });
  it('recognizes missing key and nested connection failures', () => {
    expect(agentErrorDetails(new Error('OPENAI_NOT_CONFIGURED')).code).toBe('OPENAI_NOT_CONFIGURED');
    expect(agentErrorDetails(new Error('network error', { cause: new Error('fetch failed', { cause: Object.assign(new Error('socket'), { code: 'ECONNREFUSED' }) }) })).causeCode).toBe('ECONNREFUSED');
  });
  it('never emits arbitrary provider messages, secrets or unrecognized fields', () => {
    const secret = 'sk-proj-synthetic-secret';
    const e = Object.assign(new Error(secret), { code: secret, param: secret, requestID: secret, error: { type: secret }, cause: { code: secret } });
    expect(JSON.stringify(agentErrorDetails(e))).not.toContain(secret);
    expect(agentErrorDetails(null).type).toBe('UnknownError');
  });
});
