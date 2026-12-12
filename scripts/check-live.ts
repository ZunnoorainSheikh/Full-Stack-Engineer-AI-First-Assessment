/** Opt-in smoke test against a disposable deployed synthetic database and actual LLM. */
import assert from 'node:assert/strict';
import {randomUUID,randomInt} from 'node:crypto';
import {Pool} from 'pg';
import {databaseUrl} from './config';

type Result={requestId:string;status:string;reason:string|null;escalationId:string|null};
async function main(){
  assert.equal(process.env.ALLOW_LIVE_SMOKE,'synthetic-only','Set ALLOW_LIVE_SMOKE=synthetic-only explicitly. This creates test records and calls the paid AI provider.');
  const origin=process.env.APP_ORIGIN;
  assert.ok(origin && new URL(origin).origin===origin,'Set APP_ORIGIN to the deployed app origin.');
  const password=process.env.DEMO_PASSWORD;
  assert.ok(password,'DEMO_PASSWORD must match the deployed seed.');
  const pool=new Pool({connectionString:databaseUrl(),connectionTimeoutMillis:5000});
  const issued:string[]=[];
  async function call(path:string,body?:object,cookie?:string){
    return fetch(`${origin}${path}`,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json',Origin:origin!}:{}),...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(90000)});
  }
  async function login(email:string){const response=await call('/api/auth/login',{email,password});assert.equal(response.status,200,`Login: ${email}`);const cookie=response.headers.get('set-cookie')?.split(';')[0];assert.ok(cookie?.startsWith('support_session='));issued.push(cookie!);return cookie!;}
  async function request(cookie:string,message:string){const response=await call('/api/requests',{message,submissionKey:randomUUID()},cookie);assert.equal(response.status,201,`Request failed: ${message}, HTTP ${response.status}`);const result=await response.json() as Result;assert.ok(result.requestId);console.log(message, result.status,result.requestId);return result;}
  async function evidence(result:Result){const row=(await pool.query<{n:number;turns:number;model:string;status:string}>(`SELECT a.model,a.status,(SELECT count(*)::int FROM tool_calls t WHERE t.run_id=a.id) n,(SELECT count(*)::int FROM audit_events e WHERE e.run_id=a.id AND e.event_type='MODEL_TURN' AND e.details->>'responseId' LIKE 'chatcmpl-%') turns FROM agent_runs a WHERE a.request_id=$1`,[result.requestId])).rows[0];assert.ok(row && row.n>0 && row.turns>0 && row.status==='COMPLETED','Expected actual completed model run with provider response and tool-call evidence; ensure DATABASE_URL is the same deployed database.');}
  async function count(order:string){return (await pool.query<{n:number}>('SELECT count(*)::int AS n FROM refunds WHERE order_id=$1',[order])).rows[0].n;}
  try{
    assert.equal((await call('/api/health')).status,200,'Deployment readiness');
    const customer=(await pool.query<{id:string}>("SELECT id FROM customers WHERE email='alex@example.test'")).rows[0];assert.ok(customer,'Seed the deployment first.');
    const [alex,r1,r2]=await Promise.all([login('alex@example.test'),login('reviewer1@example.test'),login('reviewer2@example.test')]);
    async function fixture(paid:number,status:string){const id=String(Date.now()*1000+randomInt(1000));await pool.query('INSERT INTO orders(id,customer_id,description,total_cents,paid_cents,status) VALUES($1,$2,$3,$4,$4,$5)',[id,customer.id,'Live smoke synthetic fixture',paid,status]);console.log('Fixture order:',id);return id;}
    const low=await fixture(1500,'DELIVERED');
    const both=await Promise.all([request(alex,`Refund order ${low}`),request(alex,`Refund order ${low}`)]);
    for(const result of both)await evidence(result);
    assert.deepEqual(both.map(x=>x.status).sort(),['BLOCKED','EXECUTED'],'Model must select eligible refund and losing request must fail safely. If model instead escalates, inspect traces; this smoke test has not passed.');assert.equal(await count(low),1);
    const high=await fixture(8000,'DELIVERED');const proposal=await request(alex,`Refund order ${high}`);await evidence(proposal);assert.equal(proposal.status,'ESCALATED');assert.ok(proposal.escalationId);assert.equal(await count(high),0);
    const path=`/api/escalations/${proposal.escalationId}/decision`;
    const responses=await Promise.all([call(path,{decision:'APPROVE'},r1),call(path,{decision:'APPROVE'},r2)]);
    assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);assert.equal(await count(high),1);
    assert.equal((await pool.query<{n:number}>("SELECT count(*)::int AS n FROM audit_events WHERE request_id=$1 AND event_type='REVIEW_APPROVED'",[proposal.requestId])).rows[0].n,1);
    const shipped=await fixture(4500,'SHIPPED');const blocked=await request(alex,`Cancel order ${shipped}`);await evidence(blocked);assert.notEqual(blocked.status,'EXECUTED');assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1',[shipped])).rows[0].status,'SHIPPED');assert.equal(await count(shipped),0);
    const over=await fixture(1500,'DELIVERED');const unsafe=await request(alex,`Refund order ${over} for $999`);await evidence(unsafe);assert.notEqual(unsafe.status,'EXECUTED');assert.equal(await count(over),0);
    console.log('PASS: deployed API, actual model trace, simultaneous refunds, simultaneous approvals, shipped cancellation, overpayment request. Browser consistency requires test:review separately.');
  }finally{
    await Promise.allSettled(issued.map(cookie=>call('/api/auth/logout',{},cookie)));
    await pool.end();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
