/** Persistence and dispatch; never accepts an actor/customer/run ID from model arguments. */
import type {Pool,PoolClient} from 'pg';
import {proposeAction,escalateCase,type AgentAuthority} from './actions';
import {AUTO_REFUND_LIMIT_CENTS,validOrderId,validateProposal} from './policy';
import {runLoop,type Model,type ModelCall,type Turn,type ToolResult} from './agent-loop';
import {agentErrorDetails} from './agent-diagnostics';
type Run={requestId:string;runId:string;customerId:string;message:string};
export type RequestResult={requestId:string;status:string;reason:string|null;escalationId:string|null;replayed?:boolean};
export class AgentError extends Error {constructor(public code:string,message:string){super(message);}}
async function tx<T>(pool:Pool,fn:(c:PoolClient)=>Promise<T>):Promise<T>{const c=await pool.connect();try{await c.query('BEGIN');await c.query("SET LOCAL lock_timeout='10s'");const value=await fn(c);await c.query('COMMIT');return value;}catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}}
async function snapshot(c:Pool|PoolClient,id:string,customerId:string):Promise<RequestResult>{const row=(await c.query<{requestId:string;status:string;reason:string|null;escalationId:string|null}>(`SELECT s.id AS "requestId",s.status,s.decision_reason AS reason,e.id AS "escalationId" FROM support_requests s LEFT JOIN escalations e ON e.request_id=s.id WHERE s.id=$1 AND s.customer_id=$2`,[id,customerId])).rows[0];if(!row)throw new AgentError('NOT_FOUND','Request not found.');return row;}
export async function startRun(pool:Pool,customerId:string,message:string,key:string,model:string):Promise<{run:Run}|{existing:RequestResult}>{return tx(pool,async c=>{
  // Serialize admission only, not provider calls or action transactions. Two distinct submissions can run concurrently.
  const customer=(await c.query('SELECT id FROM customers WHERE id=$1 FOR UPDATE',[customerId])).rows[0];if(!customer)throw new AgentError('NOT_FOUND','Customer not found.');
  const prior=(await c.query<{id:string;message:string}>('SELECT id,message FROM support_requests WHERE customer_id=$1 AND submission_key=$2',[customerId,key])).rows[0];
  if(prior){if(prior.message!==message)throw new AgentError('KEY_CONFLICT','Submission key already used for different content.');return {existing:{...await snapshot(c,prior.id,customerId),replayed:true}};}
  const recent=(await c.query<{n:number}>("SELECT count(*)::int AS n FROM support_requests WHERE customer_id=$1 AND created_at>now()-interval '1 minute'",[customerId])).rows[0];if(recent.n>=8)throw new AgentError('RATE_LIMIT','Too many requests. Try again shortly.');
  const row=(await c.query<{id:string}>("INSERT INTO support_requests(customer_id,message,status,submission_key) VALUES($1,$2,'PROCESSING',$3) RETURNING id",[customerId,message,key])).rows[0];
  const run=(await c.query<{id:string}>("INSERT INTO agent_runs(request_id,model,status) VALUES($1,$2,'RUNNING') RETURNING id",[row.id,model])).rows[0];
  await c.query("INSERT INTO audit_events(request_id,run_id,event_type,details) VALUES($1,$2,'AGENT_STARTED',$3)",[row.id,run.id,JSON.stringify({model})]);return {run:{requestId:row.id,runId:run.id,customerId,message}};
});}
function parseArgs(raw:string):unknown{try{return JSON.parse(raw) as unknown;}catch{return {invalidJson:raw};}}
function object(value:unknown):Record<string,unknown>|null{return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:null;}
function exact(p:Record<string,unknown>,keys:string[]){return Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k));}
const invalid={code:'INVALID_ARGUMENTS',message:'Invalid tool arguments. Use the registered schema.'};
const policy={currency:'USD',autoRefundLimitCents:AUTO_REFUND_LIMIT_CENTS,refund:'Delivered only; positive amount no more than payment; one refund per order.',cancel:'Unshipped only; paid cancellation requires review and full refund.',ownership:'Authenticated customer only.',ambiguity:'Unclear intent or amount requires review.',replacement:'Manual follow-up only.'};
async function complete(pool:Pool,id:string,value:unknown,error:string|null=null){await pool.query("UPDATE tool_calls SET status=$2,result=$3,error_code=$4,finished_at=now() WHERE id=$1 AND status='STARTED'",[id,error?'FAILED':'SUCCEEDED',JSON.stringify(value),error]);}
async function invoke(pool:Pool,run:Run,call:ModelCall,skip:boolean):Promise<ToolResult>{
  const args=parseArgs(call.arguments);
  // Persist the attempted call before dispatch. Unique provider ID prevents repeating a call.
  const inserted=await tx(pool,async c=>{
    // Serialize admission with recovery/finalization. A late provider response
    // must not create a STARTED tool after its run has already terminated.
    const active=(await c.query<{status:string}>('SELECT status FROM agent_runs WHERE id=$1 AND request_id=$2 FOR UPDATE',[run.runId,run.requestId])).rows[0];
    if(active?.status!=='RUNNING')throw new AgentError('RUN_TERMINAL','Agent run is no longer active.');
    return (await c.query<{id:string}>("INSERT INTO tool_calls(run_id,provider_call_id,tool_name,arguments,status) VALUES($1,$2,$3,$4,'STARTED') ON CONFLICT(run_id,provider_call_id) DO NOTHING RETURNING id",[run.runId,call.id,call.name,JSON.stringify(args)])).rows[0];
  });
  if(!inserted){const prior=(await pool.query<{result:unknown;status:string}>('SELECT result,status FROM tool_calls WHERE run_id=$1 AND provider_call_id=$2',[run.runId,call.id])).rows[0];if(!prior||prior.status==='STARTED')throw new AgentError('CALL_IN_PROGRESS','Tool call cannot be replayed.');return {value:prior.result,terminal:(await snapshot(pool,run.requestId,run.customerId)).status!=='PROCESSING'};}
  const id=inserted.id;const a:AgentAuthority={requestId:run.requestId,runId:run.runId,toolCallId:id};
  const finish=async(value:unknown,error:string|null=null):Promise<ToolResult>=>{await complete(pool,id,value,error);return {value,terminal:false};};
  if(skip)return finish({code:'SKIPPED',message:'Decision already recorded or time budget expired.'},'SKIPPED');
  const p=object(args);if(!p)return finish(invalid,invalid.code);
  switch(call.name){
    case 'get_order':{
      if(!exact(p,['orderId'])||!validOrderId(p.orderId))return finish(invalid,invalid.code);
      const row=(await pool.query(`SELECT o.id::text AS "orderId",o.description,o.currency,o.paid_cents AS "paidCents",o.status,COALESCE(r.amount_cents,0) AS "refundedCents" FROM orders o LEFT JOIN refunds r ON r.order_id=o.id WHERE o.id=$1 AND o.customer_id=$2`,[p.orderId,run.customerId])).rows[0];
      return row?finish({order:row}):finish({code:'ORDER_NOT_AVAILABLE',message:'Order is unavailable for this customer.'},'ORDER_NOT_AVAILABLE');
    }
    case 'get_policy':return exact(p,[])?finish(policy):finish(invalid,invalid.code);
    case 'request_refund':case 'request_cancellation':{
      const refund=call.name==='request_refund';if(!exact(p,refund?['orderId','amountCents','rationale']:['orderId','rationale']))return finish(invalid,invalid.code);
      const proposal={...p,action:refund?'REFUND':'CANCEL'};if(!validateProposal(proposal))return finish(invalid,invalid.code);
      const value=await proposeAction(pool,a,proposal);return {value,terminal:(await snapshot(pool,run.requestId,run.customerId)).status!=='PROCESSING'};
    }
    case 'escalate_case':{
      if(!exact(p,['reason','orderId','replacement'])||typeof p.reason!=='string'||!p.reason.trim()||p.reason.length>1000||!(p.orderId===null||validOrderId(p.orderId))||typeof p.replacement!=='boolean')return finish(invalid,invalid.code);
      const value=await escalateCase(pool,a,{reason:p.reason,orderId:p.orderId===null?undefined:p.orderId,replacement:p.replacement});return {value,terminal:(await snapshot(pool,run.requestId,run.customerId)).status!=='PROCESSING'};
    }
    default:return finish({code:'UNKNOWN_TOOL',message:'Tool is not registered.'},'UNKNOWN_TOOL');
  }
}
async function recordTurn(pool:Pool,run:Run,turn:Turn,index:number){await pool.query("INSERT INTO audit_events(request_id,run_id,event_type,details) VALUES($1,$2,'MODEL_TURN',$3)",[run.requestId,run.runId,JSON.stringify({index,responseId:turn.responseId,finishReason:turn.finishReason,toolCalls:turn.calls.map(c=>({id:c.id,name:c.name}))})]);}
const reasons:Record<string,string>={NO_ACTION:'AI did not produce an executable decision. Manual investigation required.',TURN_LIMIT:'AI tool limit reached. Manual investigation required.',TIME_BUDGET:'AI time budget reached. Manual investigation required.',PROVIDER_ERROR:'AI processing unavailable. Manual investigation required.',INTERRUPTED:'Agent run was interrupted. Manual investigation required.'};
async function finalize(pool:Pool,run:Run,code:string):Promise<RequestResult>{return tx(pool,async c=>{
  const row=(await c.query<{status:string}>('SELECT status FROM support_requests WHERE id=$1 FOR UPDATE',[run.requestId])).rows[0];
  const active=(await c.query<{status:string}>('SELECT status FROM agent_runs WHERE id=$1 FOR UPDATE',[run.runId])).rows[0];
  if(active.status!=='RUNNING')return snapshot(c,run.requestId,run.customerId);
  if(row.status==='PROCESSING'){
    const reason=reasons[code]??reasons.PROVIDER_ERROR;
    const e=(await c.query<{id:string}>("INSERT INTO escalations(request_id,customer_id,run_id,action,reason) VALUES($1,$2,$3,'INVESTIGATE',$4) RETURNING id",[run.requestId,run.customerId,run.runId,reason])).rows[0];
    await c.query("UPDATE support_requests SET status='ESCALATED',decision_reason=$2,updated_at=now() WHERE id=$1",[run.requestId,reason]);
    await c.query("INSERT INTO audit_events(request_id,run_id,event_type,details) VALUES($1,$2,'SYSTEM_ESCALATION',$3)",[run.requestId,run.runId,JSON.stringify({code,reason,escalationId:e.id})]);
  }
  await c.query("UPDATE tool_calls SET status='FAILED',error_code='INTERRUPTED',result=$2,finished_at=now() WHERE run_id=$1 AND status='STARTED'",[run.runId,JSON.stringify({code:'INTERRUPTED'})]);
  const final=await snapshot(c,run.requestId,run.customerId);
  // Preserve original committed agent decision even if a reviewer already acted.
  const decision=(await c.query<{result:unknown}>("SELECT result FROM tool_calls WHERE run_id=$1 AND result->>'status' IN ('EXECUTED','ESCALATED','BLOCKED') ORDER BY started_at DESC LIMIT 1",[run.runId])).rows[0];
  const status=code==='INTERRUPTED'?'INTERRUPTED':code==='PROVIDER_ERROR'?'FAILED':'COMPLETED';
  await c.query('UPDATE agent_runs SET status=$2,final_outcome=$3,error_code=$4,finished_at=now() WHERE id=$1',[run.runId,status,JSON.stringify({decision:decision?.result??final,caseAtFinish:final,termination:code}),code==='DECISION_RECORDED'?null:code]);
  return final;
});}
export async function processRun(pool:Pool,run:Run,model:Model,deadline:number){
  let code:string;
  let stage:'model'|'record_turn'|'tool_dispatch'='model';
  try{
    code=await runLoop({message:run.message,deadline,
      model:async(message,history)=>{stage='model';return model(message,history);},
      invoke:(call,skip)=>{stage='tool_dispatch';return invoke(pool,run,call,skip);},
      recordTurn:(turn,index)=>{stage='record_turn';return recordTurn(pool,run,turn,index);}
    });
  }catch(e){
    console.error('Agent processing failed',JSON.stringify({stage,runId:run.runId,...agentErrorDetails(e)}));
    code=Date.now()>=deadline?'TIME_BUDGET':'PROVIDER_ERROR';
  }
  return finalize(pool,run,code);
}
/** Recovery is deliberately non-replaying. The maximum live run budget is 55 seconds. */
export async function recoverInterruptedRuns(pool:Pool,customerId?:string){const rows=(await pool.query<{request_id:string;id:string;customer_id:string;message:string}>("SELECT a.request_id,a.id,s.customer_id,s.message FROM agent_runs a JOIN support_requests s ON s.id=a.request_id WHERE a.status='RUNNING' AND a.started_at<now()-interval '3 minutes' AND ($1::uuid IS NULL OR s.customer_id=$1) ORDER BY a.started_at LIMIT 20",[customerId??null])).rows;for(const r of rows)await finalize(pool,{requestId:r.request_id,runId:r.id,customerId:r.customer_id,message:r.message},'INTERRUPTED');}
export async function getRequest(pool:Pool,id:string,customerId:string){return snapshot(pool,id,customerId);}
