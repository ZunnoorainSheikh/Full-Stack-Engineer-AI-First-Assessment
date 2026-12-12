/** Integration tests: genuine PostgreSQL, injected model fixtures (not live OpenAI). */
import assert from 'node:assert/strict';
import {randomUUID,randomInt} from 'node:crypto';
import {Pool} from 'pg';
import {databaseUrl} from './config';
import {startRun,processRun,recoverInterruptedRuns} from '../src/server/agent-store';
import type {Model,ModelCall,Turn} from '../src/server/agent-loop';
const call=(name:string,args:unknown):ModelCall=>({id:randomUUID(),name,arguments:JSON.stringify(args)});
const turn=(...calls:ModelCall[]):Turn=>({calls,text:null,responseId:randomUUID(),finishReason:'tool_calls'});
async function main(){const pool=new Pool({connectionString:databaseUrl()});const customer=randomUUID(),other=randomUUID();const orders:string[]=[];
  async function order(amount=1500,owner=customer){const id=String(Date.now()*1000+randomInt(1000));await pool.query("INSERT INTO orders(id,customer_id,description,total_cents,paid_cents,status) VALUES($1,$2,'Fixture',$3,$3,'DELIVERED')",[id,owner,amount]);orders.push(id);return id;}
  async function run(message:string,model:Model,key=randomUUID()){const started=await startRun(pool,customer,message,key,'fixture');assert.ok('run' in started);return processRun(pool,started.run,model,Date.now()+30000);}
  async function count(id:string){return (await pool.query<{n:number}>('SELECT count(*)::int AS n FROM refunds WHERE order_id=$1',[id])).rows[0].n;}
  try{await pool.query("INSERT INTO customers(id,name,email) VALUES($1,'Test',$2),($3,'Other',$4)",[customer,`${customer}@test.invalid`,other,`${other}@test.invalid`]);
    const id=await order();const key=randomUUID();const executed=await run(`Refund order ${id}`,async(_m,h)=>{if(!h.length)return turn(call('get_order',{orderId:id}));assert.equal((h[0].results[0].value as {order:{paidCents:number}}).order.paidCents,1500);return turn(call('request_refund',{orderId:id,amountCents:1500,rationale:'Verified paid amount'}),call('request_refund',{orderId:id,amountCents:1500,rationale:'Duplicate attempt'}));},key);
    assert.equal(executed.status,'EXECUTED');assert.equal(await count(id),1);
    const repeat=await startRun(pool,customer,`Refund order ${id}`,key,'fixture');assert.ok('existing' in repeat);assert.equal(repeat.existing.requestId,executed.requestId);
    await assert.rejects(startRun(pool,customer,'Different message',key,'fixture'),{code:'KEY_CONFLICT'});
    const logs=(await pool.query('SELECT t.status,t.error_code FROM tool_calls t JOIN agent_runs a ON a.id=t.run_id WHERE a.request_id=$1 ORDER BY t.started_at',[executed.requestId])).rows;assert.equal(logs.length,3);assert.equal(logs[2].error_code,'SKIPPED');console.log('PASS dynamic loop, persisted tool calls, terminal skip and submission replay');
    const high=await order(8000);const escalated=await run(`Refund order ${high}`,async()=>turn(call('request_refund',{orderId:high,amountCents:8000,rationale:'Full refund'})));assert.equal(escalated.status,'ESCALATED');assert.equal(await count(high),0);
    const unsafe=await order();const blocked=await run(`Refund order ${unsafe}`,async()=>turn(call('request_refund',{orderId:unsafe,amountCents:1501,rationale:'Unsafe model proposal'})));assert.equal(blocked.status,'BLOCKED');assert.equal(await count(unsafe),0);
    const foreign=await order(1500,other);const denied=await run(`Refund order ${foreign}`,async(_m,h)=>{if(!h.length)return turn(call('get_order',{orderId:foreign}));assert.deepEqual(h[0].results[0].value,{code:'ORDER_NOT_AVAILABLE',message:'Order is unavailable for this customer.'});return turn(call('request_refund',{orderId:foreign,amountCents:1500,rationale:'Unsafe ownership'}));});assert.equal(denied.status,'BLOCKED');assert.equal(await count(foreign),0);
    const fallback=await run('No action',async()=>{throw Error('Simulated provider failure');});assert.equal(fallback.status,'ESCALATED');assert.equal((await pool.query('SELECT status,error_code FROM agent_runs WHERE request_id=$1',[fallback.requestId])).rows[0].status,'FAILED');
    const noAction=await run('No valid tool selected',async(_m,h)=>{if(!h.length)return turn(call('get_order',{orderId:id,customerId:other}),call('approve_escalation',{}));assert.equal((h[0].results[0].value as {code:string}).code,'INVALID_ARGUMENTS');assert.equal((h[0].results[1].value as {code:string}).code,'UNKNOWN_TOOL');return turn();});assert.equal(noAction.status,'ESCALATED');
    const interrupted=await startRun(pool,customer,'Interrupted request',randomUUID(),'fixture');assert.ok('run' in interrupted);await pool.query("UPDATE agent_runs SET started_at=now()-interval '4 minutes' WHERE id=$1",[interrupted.run.runId]);await recoverInterruptedRuns(pool,customer);assert.equal((await pool.query('SELECT status FROM agent_runs WHERE id=$1',[interrupted.run.runId])).rows[0].status,'INTERRUPTED');assert.equal((await pool.query('SELECT status FROM support_requests WHERE id=$1',[interrupted.run.requestId])).rows[0].status,'ESCALATED');
    // Reproduce a provider response arriving after recovery; no tool may be admitted.
    const late=await startRun(pool,customer,'Late response',randomUUID(),'fixture');assert.ok('run' in late);
    const lateOrder=await order();
    const outcome=await processRun(pool,late.run,async()=>{
      await pool.query("UPDATE agent_runs SET started_at=now()-interval '4 minutes' WHERE id=$1",[late.run.runId]);
      await recoverInterruptedRuns(pool,customer);
      return turn(call('request_refund',{orderId:lateOrder,amountCents:1500,rationale:'Late model response'}));
    },Date.now()+30000);
    assert.equal(outcome.status,'ESCALATED');assert.equal(await count(lateOrder),0);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM tool_calls WHERE run_id=$1',[late.run.runId])).rows[0].n,0);
    console.log('PASS late provider response cannot admit tools after recovery');
    console.log('PASS escalation, ownership, overpayment, provider failure, no-action and recovery');
  }finally{try{const ids=(await pool.query<{id:string}>('SELECT id FROM support_requests WHERE customer_id=$1',[customer])).rows.map(r=>r.id);await pool.query('DELETE FROM audit_events WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM refunds WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM escalations WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM tool_calls WHERE run_id IN (SELECT id FROM agent_runs WHERE request_id=ANY($1::uuid[]))',[ids]);await pool.query('DELETE FROM agent_runs WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM support_requests WHERE id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM orders WHERE id=ANY($1::bigint[])',[orders]);await pool.query('DELETE FROM customers WHERE id=ANY($1::uuid[])',[[customer,other]]);}finally{await pool.end();}}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
