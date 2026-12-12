/** Real PostgreSQL integration tests. Run against a migrated disposable/demo DB. */
import assert from 'node:assert/strict';
import {randomUUID,randomInt} from 'node:crypto';
import {Pool} from 'pg';
import {databaseUrl} from './config';
import {proposeAction,decideEscalation,escalateCase,type AgentAuthority} from '../src/server/actions';
import type {Proposal} from '../src/server/policy';
async function main(){
 const pool=new Pool({connectionString:databaseUrl(),max:12});
 const customer=randomUUID(),other=randomUUID(),reviewers=[randomUUID(),randomUUID()],customerUser=randomUUID();
 const ids:string[]=[];const orderIds:string[]=[];
 const suffix=randomUUID();
 async function order(paid=1500,status='DELIVERED',owner=customer){const id=String(Date.now()*1000+randomInt(1000));await pool.query('INSERT INTO orders(id,customer_id,description,total_cents,paid_cents,status) VALUES($1,$2,$3,$4,$5,$6)',[id,owner,'Integration fixture',Math.max(paid,1500),paid,status]);orderIds.push(id);return id;}
 async function agent(message:string,tool='request_refund',owner=customer):Promise<AgentAuthority>{const requestId=randomUUID(),runId=randomUUID(),toolCallId=randomUUID();ids.push(requestId);await pool.query("INSERT INTO support_requests(id,customer_id,message,status) VALUES($1,$2,$3,'PROCESSING')",[requestId,owner,message]);await pool.query("INSERT INTO agent_runs(id,request_id,model,status) VALUES($1,$2,'test-fixture','RUNNING')",[runId,requestId]);await pool.query("INSERT INTO tool_calls(id,run_id,provider_call_id,tool_name,arguments,status) VALUES($1,$2,$3,$4,'{}','STARTED')",[toolCallId,runId,toolCallId,tool]);return {requestId,runId,toolCallId};}
 const refund=(orderId:string,amountCents=1500):Proposal=>({action:'REFUND',orderId,amountCents,rationale:'Integration test'});
 const cancel=(orderId:string):Proposal=>({action:'CANCEL',orderId,rationale:'Integration test'});
 async function count(id:string){return (await pool.query<{n:number}>('SELECT count(*)::int AS n FROM refunds WHERE order_id=$1',[id])).rows[0].n;}
 // Hold the contested row on a third connection; start competing operations on independent pooled connections.
 // Observe actual blocked sessions, then release the lock. No sleeps are used as correctness assertions.
 async function contend<T>(table:'orders'|'support_requests',id:string,ops:[()=>Promise<T>,()=>Promise<T>]):Promise<T[]>{
  const c=await pool.connect();let tasks:Promise<T[]>|undefined;
  try{await c.query('BEGIN');await c.query(`SELECT id FROM ${table} WHERE id=$1 FOR UPDATE`,[id]);
   // Separate tagged pool for each run is unnecessary: each transaction reserves its own client.
   tasks=Promise.all(ops.map(fn=>fn()));tasks.catch(()=>{});
   const pid=(await c.query<{pid:number}>('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   const deadline=Date.now()+6000;let blocked=0;
   while(Date.now()<deadline){blocked=(await pool.query<{n:number}>(`WITH RECURSIVE waiting(pid) AS (SELECT pid FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)) UNION SELECT a.pid FROM pg_stat_activity a JOIN waiting w ON w.pid=ANY(pg_blocking_pids(a.pid))) SELECT count(*)::int AS n FROM waiting`,[pid])).rows[0].n;if(blocked>=2)break;await new Promise(r=>setTimeout(r,20));}
   assert.ok(blocked>=2,'Both competing transactions must be waiting on the contested lock');await c.query('COMMIT');return await tasks;
  }finally{await c.query('ROLLBACK');c.release();if(tasks)await tasks.catch(()=>{});}
 }
 try{
  await pool.query('INSERT INTO customers(id,name,email) VALUES($1,$2,$3),($4,$5,$6)',[customer,'Test customer',`${suffix}-a@test.invalid`,other,'Other customer',`${suffix}-b@test.invalid`]);
  for(const [i,id] of reviewers.entries())await pool.query("INSERT INTO users(id,email,name,password_hash,role) VALUES($1,$2,'Integration reviewer','unused','REVIEWER')",[id,`${suffix}-r${i}@test.invalid`]);
  await pool.query("INSERT INTO users(id,email,name,password_hash,role,customer_id) VALUES($1,$2,'Integration customer','unused','CUSTOMER',$3)",[customerUser,`${suffix}-c@test.invalid`,customer]);
  const id=await order();const a=await agent(`Refund order ${id}`),b=await agent(`Refund order ${id}`);
  const concurrent=await contend('orders',id,[()=>proposeAction(pool,a,refund(id)),()=>proposeAction(pool,b,refund(id))]);
  assert.deepEqual(concurrent.map(x=>x.status).sort(),['BLOCKED','EXECUTED']);assert.equal(await count(id),1);assert.ok(concurrent.some(x=>x.code==='ALREADY_REFUNDED'));console.log('PASS concurrent refund: exactly one ledger row');
  const win=concurrent[0].status==='EXECUTED'?a:b;assert.equal((await proposeAction(pool,win,refund(id))).status,'EXECUTED');assert.equal(await count(id),1);
  const high=await order(8000);const h=await agent(`Refund order ${high}`);const esc=await proposeAction(pool,h,refund(high,8000));assert.equal(esc.status,'ESCALATED');assert.equal(await count(high),0);assert.ok(esc.escalationId);
  await assert.rejects(decideEscalation(pool,customerUser,esc.escalationId,'APPROVE',''),{code:'FORBIDDEN'});
  await assert.rejects(pool.query('UPDATE escalations SET amount_cents=1 WHERE id=$1',[esc.escalationId]),{code:'23514'});
  const approval=await contend('support_requests',h.requestId,[()=>decideEscalation(pool,reviewers[0],esc.escalationId!,'APPROVE',''),()=>decideEscalation(pool,reviewers[1],esc.escalationId!,'APPROVE','')]);
  assert.deepEqual(approval.map(x=>x.status).sort(),['CONFLICT','EXECUTED']);assert.equal(approval.find(x=>x.status==='CONFLICT')?.escalationStatus,'APPROVED');assert.equal(await count(high),1);assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE request_id=$1 AND event_type='REVIEW_APPROVED'",[h.requestId])).rows[0].n,1);console.log('PASS concurrent approvals, role enforcement, immutable proposal');
  const race=await order(8000);const raceAgent=await agent(`Refund order ${race}`);const raceEsc=await proposeAction(pool,raceAgent,refund(race,8000));const choices=await contend('support_requests',raceAgent.requestId,[()=>decideEscalation(pool,reviewers[0],raceEsc.escalationId!,'APPROVE',''),()=>decideEscalation(pool,reviewers[1],raceEsc.escalationId!,'REJECT','No')]);assert.equal(choices.filter(x=>x.status==='CONFLICT').length,1);assert.equal(await count(race),choices.some(x=>x.status==='EXECUTED')?1:0);
  const invalid=await order();for(const amount of [1501,0,-1,1.5]){const ar=await agent(`Refund order ${invalid}`);assert.equal((await proposeAction(pool,ar,refund(invalid,amount))).status,'BLOCKED');}assert.equal(await count(invalid),0);
  const foreign=await order(1500,'DELIVERED',other);for(const key of [foreign,'9223372036854775807']){const ar=await agent(`Refund order ${key}`);assert.equal((await proposeAction(pool,ar,refund(key))).code,'ORDER_NOT_AVAILABLE');}assert.equal(await count(foreign),0);
  const shipped=await order(1500,'SHIPPED');const s=await agent(`Cancel order ${shipped}`,'request_cancellation');assert.equal((await proposeAction(pool,s,cancel(shipped))).code,'ORDER_NOT_CANCELLABLE');
  const unpaid=await order(0,'UNSHIPPED');const u=await agent(`Cancel order ${unpaid}`,'request_cancellation');assert.equal((await proposeAction(pool,u,cancel(unpaid))).status,'EXECUTED');assert.equal(await count(unpaid),0);
  const cancelRace=await order(0,'UNSHIPPED');const ca=await agent(`Cancel order ${cancelRace}`,'request_cancellation'),cb=await agent(`Cancel order ${cancelRace}`,'request_cancellation');const cancels=await contend('orders',cancelRace,[()=>proposeAction(pool,ca,cancel(cancelRace)),()=>proposeAction(pool,cb,cancel(cancelRace))]);assert.deepEqual(cancels.map(x=>x.status).sort(),['BLOCKED','EXECUTED']);assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE order_id=$1 AND event_type='CANCELLATION_EXECUTED'",[cancelRace])).rows[0].n,1);
  const paid=await order(3500,'UNSHIPPED');const p=await agent(`Cancel order ${paid}`,'request_cancellation');const pe=await proposeAction(pool,p,cancel(paid));assert.equal(pe.status,'ESCALATED');assert.equal((await decideEscalation(pool,reviewers[0],pe.escalationId!,'APPROVE','')).status,'EXECUTED');assert.equal(await count(paid),1);assert.equal((await pool.query('SELECT status FROM orders WHERE id=$1',[paid])).rows[0].status,'CANCELLED');
  const stale=await order(3500,'UNSHIPPED');const st=await agent(`Cancel order ${stale}`,'request_cancellation');const se=await proposeAction(pool,st,cancel(stale));await pool.query("UPDATE orders SET status='SHIPPED' WHERE id=$1",[stale]);assert.equal((await decideEscalation(pool,reviewers[0],se.escalationId!,'APPROVE','')).status,'BLOCKED');assert.equal(await count(stale),0);
  const changed=await order(3500,'UNSHIPPED');const ch=await agent(`Cancel order ${changed}`,'request_cancellation');const ce=await proposeAction(pool,ch,cancel(changed));await pool.query('UPDATE orders SET paid_cents=2000 WHERE id=$1',[changed]);assert.equal((await decideEscalation(pool,reviewers[0],ce.escalationId!,'APPROVE','')).code,'PAYMENT_STATE_CHANGED');assert.equal(await count(changed),0);
  const ambiguous=await order();const am=await agent(`Do not refund order ${ambiguous}`);const ae=await proposeAction(pool,am,refund(ambiguous));assert.equal(ae.status,'ESCALATED');assert.equal(await count(ambiguous),0);assert.equal((await decideEscalation(pool,reviewers[0],ae.escalationId!,'REJECT','No intent')).status,'REJECTED');
  const manual=await agent('Damaged product','escalate_case');const me=await escalateCase(pool,manual,{reason:'Manual replacement',replacement:true});assert.equal((await decideEscalation(pool,reviewers[0],me.escalationId!,'APPROVE','')).code,'MANUAL_FOLLOW_UP');
  console.log('PASS guardrails, stale proposals, paid cancellation, manual review, approve/reject race');
 }finally{
  try{await pool.query('DELETE FROM audit_events WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM refunds WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM escalations WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM tool_calls WHERE run_id IN (SELECT id FROM agent_runs WHERE request_id=ANY($1::uuid[]))',[ids]);await pool.query('DELETE FROM agent_runs WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM support_requests WHERE id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM orders WHERE id=ANY($1::bigint[])',[orderIds]);await pool.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[...reviewers,customerUser]]);await pool.query('DELETE FROM customers WHERE id=ANY($1::uuid[])',[[customer,other]]);}finally{await pool.end();}
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
