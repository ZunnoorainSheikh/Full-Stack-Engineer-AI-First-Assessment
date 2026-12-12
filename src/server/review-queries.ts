import 'server-only';
import {db} from './db';
import {hardDenial,validateProposal} from './policy';
import type {CaseDetail,Filter,QueueData,QueueItem,ReviewOrder,ReviewProposal} from '@/lib/review';
const base=`FROM support_requests s JOIN customers c ON c.id=s.customer_id LEFT JOIN escalations e ON e.request_id=s.id`;
const columns=`s.id,s.message,s.status,s.decision_reason,s.created_at,s.updated_at,c.name AS customer_name,e.status AS escalation_status,e.action, (SELECT a.details->>'source' FROM audit_events a WHERE a.request_id=s.id AND a.event_type IN ('REFUND_EXECUTED','CANCELLATION_EXECUTED') ORDER BY a.id DESC LIMIT 1) AS decision_source`;
const where=`WHERE ($1='ALL' OR ($1='PENDING' AND e.status='PENDING') OR ($1='PROCESSING' AND s.status IN ('RECEIVED','PROCESSING')) OR s.status=$1) AND ($2='' OR strpos(lower(s.message),lower($2))>0 OR strpos(lower(c.name),lower($2))>0 OR strpos(s.id::text,lower($2))>0 OR strpos(COALESCE(e.order_id::text,''),$2)>0)`;
export async function reviewQueue(filter:Filter,search:string,page:number):Promise<QueueData>{
  const c=await db().connect();const pageSize=25;
  try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const counts=(await c.query<QueueData['counts']>(`SELECT count(*)::int AS total,count(*) FILTER (WHERE e.status='PENDING')::int AS pending,count(*) FILTER (WHERE s.status IN ('RECEIVED','PROCESSING'))::int AS processing,count(*) FILTER (WHERE s.status='EXECUTED')::int AS executed,count(*) FILTER (WHERE s.status='BLOCKED')::int AS blocked ${base}`)).rows[0];
    const matched=(await c.query<{n:number}>(`SELECT count(*)::int AS n ${base} ${where}`,[filter,search])).rows[0].n;
    const current=Math.min(page,Math.max(1,Math.ceil(matched/pageSize)));
    const items=(await c.query<QueueItem>(`SELECT ${columns} ${base} ${where} ORDER BY (e.status IS DISTINCT FROM 'PENDING'),s.created_at DESC,s.id DESC LIMIT $3 OFFSET $4`,[filter,search,pageSize,(current-1)*pageSize])).rows;
    await c.query('COMMIT');return {items,counts,matched,page:current,pageSize};
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
export async function reviewDetail(id:string):Promise<CaseDetail|null>{
  const c=await db().connect();try{await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const request=(await c.query<CaseDetail['request']>(`SELECT ${columns},s.customer_id ${base} WHERE s.id=$1`,[id])).rows[0];if(!request){await c.query('COMMIT');return null;}
    const proposal=(await c.query<ReviewProposal>(`SELECT e.id,e.action,e.order_id::text,e.amount_cents,e.proposed_paid_cents,e.reason,e.status,u.name AS reviewer_name,e.decision_reason,e.decided_at FROM escalations e LEFT JOIN users u ON u.id=e.reviewer_id WHERE e.request_id=$1`,[id])).rows[0]??null;
    // Only verified order associations, scoped to the request's customer. Never trust raw model arguments.
    const orders=(await c.query<ReviewOrder>(`SELECT o.id::text,o.customer_id,o.description,o.status,o.currency,o.total_cents,o.paid_cents,COALESCE(r.amount_cents,0) AS refunded_cents FROM orders o LEFT JOIN refunds r ON r.order_id=o.id WHERE o.customer_id=$2 AND (EXISTS (SELECT 1 FROM escalations e WHERE e.request_id=$1 AND e.order_id=o.id) OR EXISTS (SELECT 1 FROM refunds f WHERE f.request_id=$1 AND f.order_id=o.id) OR EXISTS (SELECT 1 FROM audit_events a WHERE a.request_id=$1 AND a.order_id=o.id) OR EXISTS (SELECT 1 FROM tool_calls t JOIN agent_runs a ON a.id=t.run_id WHERE a.request_id=$1 AND t.tool_name='get_order' AND t.status='SUCCEEDED' AND t.result->'order'->>'orderId'=o.id::text)) ORDER BY o.id`,[id,request.customer_id])).rows;
    const runs=(await c.query<CaseDetail['runs'][number]>(`SELECT id,model,status,started_at,finished_at,error_code,final_outcome FROM agent_runs WHERE request_id=$1 ORDER BY started_at,id`,[id])).rows;
    const calls=(await c.query<CaseDetail['calls'][number]>(`SELECT t.id,t.run_id,t.tool_name,t.arguments,t.result,t.status,t.error_code,t.started_at,t.finished_at FROM tool_calls t JOIN agent_runs a ON a.id=t.run_id WHERE a.request_id=$1 ORDER BY t.started_at,t.id`,[id])).rows;
    const events=(await c.query<CaseDetail['events'][number]>(`SELECT a.id::text,a.event_type,a.details,a.created_at,u.name AS actor_name FROM audit_events a LEFT JOIN users u ON u.id=a.actor_user_id WHERE a.request_id=$1 ORDER BY a.created_at,a.id`,[id])).rows;
    let warning:string|null=null;
    if(proposal?.status==='PENDING'&&['REFUND','CANCEL'].includes(proposal.action)){
      const p=proposal.action==='REFUND'?{action:'REFUND',orderId:proposal.order_id,amountCents:proposal.amount_cents,rationale:proposal.reason}:{action:'CANCEL',orderId:proposal.order_id,rationale:proposal.reason};
      const order=orders.find(o=>o.id===proposal.order_id)??null;
      warning=!validateProposal(p)?'Stored proposal is invalid.':hardDenial(p,order,request.customer_id)?.message??(order?.paid_cents!==proposal.proposed_paid_cents?'Payment changed since proposal. A new review is required.':null);
    }
    await c.query('COMMIT');return {request,proposal,orders,runs,calls,events,warning};
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
