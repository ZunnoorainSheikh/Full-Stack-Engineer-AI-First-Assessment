/** Server-side domain service. No HTTP or LLM dependency; inject a real pg pool. */
import type {Pool,PoolClient} from 'pg';
import {hardDenial,reviewReason,validateProposal,validOrderId,type OrderFacts,type Proposal} from './policy';
export type DecisionStatus='EXECUTED'|'ESCALATED'|'BLOCKED'|'REJECTED'|'CONFLICT';
export type Outcome={status:DecisionStatus;code:string;message:string;requestId:string;escalationId?:string;refundId?:string;escalationStatus?:string;requestStatus?:string};
export type AgentAuthority={requestId:string;runId:string;toolCallId:string};
type CaseRow={id:string;customer_id:string;message:string;status:string};
type Escalation={id:string;request_id:string;customer_id:string;order_id:string|null;run_id:string|null;action:string;amount_cents:number|null;proposed_paid_cents:number|null;reason:string;status:string};
export class ActionError extends Error {constructor(public code:string,message:string){super(message);}}
async function tx<T>(pool:Pool,work:(c:PoolClient)=>Promise<T>):Promise<T>{
  const c=await pool.connect();
  try{await c.query('BEGIN ISOLATION LEVEL READ COMMITTED');await c.query("SET LOCAL lock_timeout = '10s'");const result=await work(c);await c.query('COMMIT');return result;}
  catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
async function lockCase(c:PoolClient,id:string){const r=(await c.query<CaseRow>('SELECT id,customer_id,message,status FROM support_requests WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!r)throw new ActionError('NOT_FOUND','Case not found.');return r;}
async function lockOrder(c:PoolClient,customerId:string,orderId:string):Promise<OrderFacts|null>{
  // Separate SELECT statements: READ COMMITTED obtains a fresh snapshot after waiting for the lock.
  const order=(await c.query<Omit<OrderFacts,'refunded_cents'>>('SELECT id::text,customer_id,paid_cents,status FROM orders WHERE id=$1 AND customer_id=$2 FOR UPDATE',[orderId,customerId])).rows[0];
  if(!order)return null;
  const refund=(await c.query<{amount_cents:number}>('SELECT amount_cents FROM refunds WHERE order_id=$1',[orderId])).rows[0];
  return {...order,refunded_cents:refund?.amount_cents??0};
}
async function audit(c:PoolClient,caseId:string,event:string,details:object,orderId:string|null=null,runId:string|null=null,actorId:string|null=null){await c.query('INSERT INTO audit_events(request_id,order_id,actor_user_id,run_id,event_type,details) VALUES($1,$2,$3,$4,$5,$6)',[caseId,orderId,actorId,runId,event,JSON.stringify(details)]);}
async function setCase(c:PoolClient,id:string,status:string,message:string){await c.query('UPDATE support_requests SET status=$2,decision_reason=$3,updated_at=now() WHERE id=$1',[id,status,message]);}
function result(caseId:string,status:DecisionStatus,code:string,message:string,extra:Partial<Outcome>={}):Outcome{return {requestId:caseId,status,code,message,...extra};}
async function lockAgent(c:PoolClient,a:AgentAuthority){
  const request=await lockCase(c,a.requestId);
  const run=(await c.query<{status:string}>('SELECT status FROM agent_runs WHERE id=$1 AND request_id=$2 FOR UPDATE',[a.runId,a.requestId])).rows[0];
  const tool=(await c.query<{status:string;result:Outcome|null;tool_name:string}>('SELECT status,result,tool_name FROM tool_calls WHERE id=$1 AND run_id=$2 FOR UPDATE',[a.toolCallId,a.runId])).rows[0];
  if(!run||!tool)throw new ActionError('INVALID_AGENT_CONTEXT','Agent run or tool call not found.');
  if(tool.status!=='STARTED'){if(tool.result)return {request,replay:tool.result,toolName:tool.tool_name};throw new ActionError('TOOL_TERMINAL','Tool call already finished.');}
  if(run.status!=='RUNNING')throw new ActionError('INVALID_AGENT_CONTEXT','Agent run is not active.');
  return {request,replay:null,toolName:tool.tool_name};
}
async function completeTool(c:PoolClient,a:AgentAuthority,outcome:Outcome){await c.query("UPDATE tool_calls SET status=$2,result=$3,error_code=$4,finished_at=now() WHERE id=$1 AND status='STARTED'",[a.toolCallId,outcome.status==='BLOCKED'||outcome.status==='CONFLICT'?'FAILED':'SUCCEEDED',JSON.stringify(outcome),outcome.status==='BLOCKED'||outcome.status==='CONFLICT'?outcome.code:null]);return outcome;}
async function execute(c:PoolClient,request:CaseRow,p:Proposal,order:OrderFacts,runId:string|null,escalationId:string|null,actorId:string|null):Promise<Outcome>{
  // Caller already locked request and order, and revalidated hardDenial in this transaction.
  const amount=p.action==='REFUND'?p.amountCents:order.paid_cents;
  let refundId:string|undefined;
  if(amount>0){
    const inserted=(await c.query<{id:string}>(`INSERT INTO refunds(order_id,customer_id,request_id,escalation_id,run_id,amount_cents) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(order_id) DO NOTHING RETURNING id`,[p.orderId,request.customer_id,request.id,escalationId,runId,amount])).rows[0];
    if(!inserted)return result(request.id,'BLOCKED','ALREADY_REFUNDED','This order has already been refunded.');
    refundId=inserted.id;
  }
  if(p.action==='CANCEL'){
    const updated=await c.query("UPDATE orders SET status='CANCELLED',updated_at=now() WHERE id=$1 AND status='UNSHIPPED'",[p.orderId]);
    if(updated.rowCount!==1)throw new ActionError('ORDER_STATE_CHANGED','Order state changed; transaction rolled back.');
  }
  const message=p.action==='REFUND'?'Refund recorded in the simulated ledger.':amount>0?'Order cancelled and full refund recorded.':'Unpaid order cancelled.';
  await audit(c,request.id,p.action==='REFUND'?'REFUND_EXECUTED':'CANCELLATION_EXECUTED',{amountCents:amount,refundId,escalationId,source:actorId?'REVIEWER':'AGENT',rationale:p.rationale},p.orderId,runId,actorId);
  return result(request.id,'EXECUTED','EXECUTED',message,{...(refundId?{refundId}:{}),...(escalationId?{escalationId}:{})});
}
async function createProposal(c:PoolClient,r:CaseRow,runId:string,action:string,orderId:string|null,amount:number|null,reason:string,rationale:string,paidCents:number|null=null){
  const row=(await c.query<{id:string}>('INSERT INTO escalations(request_id,customer_id,order_id,run_id,action,amount_cents,reason,proposed_paid_cents) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',[r.id,r.customer_id,orderId,runId,action,amount,reason,paidCents])).rows[0];
  await setCase(c,r.id,'ESCALATED',reason);
  await audit(c,r.id,'ESCALATION_CREATED',{escalationId:row.id,action,amountCents:amount,paidCents,reason,rationale},orderId,runId);
  return result(r.id,'ESCALATED','REVIEW_REQUIRED',reason,{escalationId:row.id,escalationStatus:'PENDING'});
}
export async function proposeAction(pool:Pool,a:AgentAuthority,input:unknown):Promise<Outcome>{return tx(pool,async c=>{
  const {request:r,replay,toolName}=await lockAgent(c,a);if(replay)return replay;
  if(r.status!=='PROCESSING')return completeTool(c,a,result(r.id,'CONFLICT','CASE_TERMINAL','Case already has a decision.',{requestStatus:r.status}));
  if(!validateProposal(input)||toolName!==(input.action==='REFUND'?'request_refund':'request_cancellation')){
    const out=result(r.id,'BLOCKED','INVALID_PROPOSAL','Invalid action, order reference or amount.');await setCase(c,r.id,'BLOCKED',out.message);await audit(c,r.id,'ACTION_BLOCKED',{code:out.code},null,a.runId);return completeTool(c,a,out);
  }
  const p=input;const order=await lockOrder(c,r.customer_id,p.orderId);const denial=hardDenial(p,order,r.customer_id);
  if(denial||!order){const d=denial??{code:'ORDER_NOT_AVAILABLE',message:'Order is unavailable for this customer.'};const out=result(r.id,'BLOCKED',d.code,d.message);await setCase(c,r.id,'BLOCKED',d.message);await audit(c,r.id,'ACTION_BLOCKED',{code:d.code,action:p.action},order?.id??null,a.runId);return completeTool(c,a,out);}
  const reason=reviewReason(r.message,p,order);
  if(reason)return completeTool(c,a,await createProposal(c,r,a.runId,p.action,p.orderId,p.action==='REFUND'?p.amountCents:null,reason,p.rationale,order.paid_cents));
  const out=await execute(c,r,p,order,a.runId,null,null);await setCase(c,r.id,out.status,out.message);if(out.status==='BLOCKED')await audit(c,r.id,'ACTION_BLOCKED',{code:out.code},p.orderId,a.runId);return completeTool(c,a,out);
});}
/** Nonfinancial fallback. The proposed action cannot be edited into a financial one. */
export async function escalateCase(pool:Pool,a:AgentAuthority,input:{reason:string;orderId?:string;replacement?:boolean}):Promise<Outcome>{return tx(pool,async c=>{
  const {request:r,replay,toolName}=await lockAgent(c,a);if(replay)return replay;
  if(r.status!=='PROCESSING')return completeTool(c,a,result(r.id,'CONFLICT','CASE_TERMINAL','Case already has a decision.',{requestStatus:r.status}));
  if(toolName!=='escalate_case'||typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>1000||(input.orderId!==undefined&&!validOrderId(input.orderId)))return completeTool(c,a,result(r.id,'BLOCKED','INVALID_PROPOSAL','Invalid escalation arguments.'));
  const order=input.orderId?await lockOrder(c,r.customer_id,input.orderId):null;
  // Do not persist a foreign/hallucinated order association.
  const reason=input.orderId&&!order?'Order could not be verified; manual investigation required.':input.reason.trim();
  return completeTool(c,a,await createProposal(c,r,a.runId,input.replacement&&(!input.orderId||order)?'REPLACEMENT':'INVESTIGATE',order?.id??null,null,reason,reason));
});}
export async function decideEscalation(pool:Pool,reviewerId:string,escalationId:string,decision:'APPROVE'|'REJECT',note:string):Promise<Outcome>{return tx(pool,async c=>{
  if((decision!=='APPROVE'&&decision!=='REJECT')||typeof note!=='string'||note.length>1000)throw new ActionError('INVALID_DECISION','Invalid review decision.');
  const reviewer=(await c.query('SELECT id FROM users WHERE id=$1 AND role=\'REVIEWER\' AND active FOR SHARE',[reviewerId])).rows[0];if(!reviewer)throw new ActionError('FORBIDDEN','Reviewer authority required.');
  const pointer=(await c.query<{request_id:string}>('SELECT request_id FROM escalations WHERE id=$1',[escalationId])).rows[0];if(!pointer)throw new ActionError('NOT_FOUND','Escalation not found.');
  const r=await lockCase(c,pointer.request_id);
  const e=(await c.query<Escalation>('SELECT * FROM escalations WHERE id=$1 FOR UPDATE',[escalationId])).rows[0];if(!e)throw new ActionError('NOT_FOUND','Escalation not found.');
  const extra={escalationId:e.id,escalationStatus:e.status,requestStatus:r.status};
  if(e.status!=='PENDING'||r.status!=='ESCALATED')return result(r.id,'CONFLICT','ALREADY_DECIDED','This case has already been decided. Refresh to see its current state.',extra);
  if(decision==='APPROVE'&&e.action!=='REFUND'&&e.action!=='CANCEL')return result(r.id,'CONFLICT','MANUAL_FOLLOW_UP','This case requires manual follow-up; there is no executable proposal.',extra);
  let out:Outcome;let next:string;let orderId:string|null=e.order_id;
  if(decision==='REJECT'){next='REJECTED';out=result(r.id,'REJECTED','REJECTED',note.trim()||'Reviewer rejected the proposal.');}
  else{
    const p:unknown=e.action==='REFUND'?{action:'REFUND',orderId:e.order_id,amountCents:e.amount_cents,rationale:e.reason}:{action:'CANCEL',orderId:e.order_id,rationale:e.reason};
    if(!validateProposal(p)){out=result(r.id,'BLOCKED','INVALID_PROPOSAL','Stored proposal is invalid.');next='BLOCKED';}
    else {const order=await lockOrder(c,r.customer_id,p.orderId);const denial=hardDenial(p,order,r.customer_id);orderId=order?.id??null;
      if(denial||!order){out=result(r.id,'BLOCKED',denial?.code??'ORDER_NOT_AVAILABLE',denial?.message??'Order is unavailable.');next='BLOCKED';}
      else if(e.proposed_paid_cents===null||e.proposed_paid_cents!==order.paid_cents){out=result(r.id,'BLOCKED','PAYMENT_STATE_CHANGED','Payment amount changed since proposal; a new review is required.');next='BLOCKED';}
      else{out=await execute(c,r,p,order,e.run_id,e.id,reviewerId);next=out.status==='EXECUTED'?'APPROVED':'BLOCKED';}
    }
  }
  await c.query('UPDATE escalations SET status=$2,reviewer_id=$3,decision_reason=$4,decided_at=now() WHERE id=$1',[e.id,next,reviewerId,out.message]);
  await setCase(c,r.id,out.status,out.message);
  await audit(c,r.id,`REVIEW_${next}`,{escalationId:e.id,code:out.code,note:note.trim()},orderId,e.run_id,reviewerId);
  return {...out,escalationId:e.id,escalationStatus:next,requestStatus:out.status};
});}
