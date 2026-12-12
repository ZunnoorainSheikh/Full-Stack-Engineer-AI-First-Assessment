/** Pure deterministic policy. Never takes model confidence or reviewer identity as input. */
export const AUTO_REFUND_LIMIT_CENTS = 2500;
export type Action = 'REFUND' | 'CANCEL';
export type Proposal = {action:'REFUND';orderId:string;amountCents:number;rationale:string} | {action:'CANCEL';orderId:string;rationale:string};
export type OrderFacts = {id:string;customer_id:string;paid_cents:number;status:string;refunded_cents:number};
export type Denial = {code:string;message:string};
export function validOrderId(id:unknown):id is string {
  return typeof id==='string' && /^[1-9]\d{0,18}$/.test(id) && BigInt(id)<=9223372036854775807n;
}
export function validateProposal(value:unknown):value is Proposal {
  if(!value || typeof value!=='object') return false;
  const p=value as Record<string,unknown>;
  if(!validOrderId(p.orderId)||typeof p.rationale!=='string'||!p.rationale.trim()||p.rationale.length>1000) return false;
  if(p.action==='CANCEL') return Object.keys(p).every(k=>['action','orderId','rationale'].includes(k));
  return p.action==='REFUND' && Object.keys(p).every(k=>['action','orderId','amountCents','rationale'].includes(k)) && typeof p.amountCents==='number' && Number.isSafeInteger(p.amountCents) && p.amountCents>0 && p.amountCents<=2147483647;
}
export function hardDenial(proposal:Proposal,order:OrderFacts|null,customerId:string):Denial|null {
  if(!order||order.customer_id!==customerId||order.id!==proposal.orderId) return {code:'ORDER_NOT_AVAILABLE',message:'Order is unavailable for this customer.'};
  if(proposal.action==='REFUND') {
    if(!Number.isSafeInteger(proposal.amountCents)||proposal.amountCents<=0||proposal.amountCents>order.paid_cents) return {code:'INVALID_AMOUNT',message:'Refund must be positive and cannot exceed the amount paid.'};
    if(order.refunded_cents>0) return {code:'ALREADY_REFUNDED',message:'This order has already been refunded.'};
    if(order.status!=='DELIVERED') return {code:'ORDER_NOT_REFUNDABLE',message:'Only delivered orders qualify for standalone refunds.'};
  } else {
    if(order.status!=='UNSHIPPED') return {code:'ORDER_NOT_CANCELLABLE',message:'Only unshipped orders can be cancelled.'};
    if(order.refunded_cents>0) return {code:'ALREADY_REFUNDED',message:'Cancellation cannot issue a second refund.'};
  }
  return null;
}
/** Deliberately small, anchored grammar. No model-derived intent/amount is trusted. */
export function explicitIntent(message:string,proposal:Proposal,order:OrderFacts):boolean {
  const input=message.trim();
  if(proposal.action==='CANCEL') {
    const match=/^(?:please\s+)?(?:cancel(?:\s+my)?(?:\s+order)|i\s+want\s+to\s+cancel\s+(?:my\s+)?order)\s+#?([1-9]\d*)(?:\s*,\s*it (?:hasn't|has not) shipped)?[.!]?$/i.exec(input);
    return match?.[1]===proposal.orderId;
  }
  const match=/^(?:please\s+)?(?:refund\s+(?:my\s+)?order|i\s+want\s+a\s+refund\s+for(?:\s+(?:my\s+)?order)?)\s+#?([1-9]\d*)(?:\s+(?:for\s+)?\$(\d{1,7})(?:\.(\d{1,2}))?)?[.!]?$/i.exec(input);
  if(!match||match[1]!==proposal.orderId) return false;
  const expected=match[2]===undefined?order.paid_cents:Number(match[2])*100+Number((match[3]??'').padEnd(2,'0'));
  return proposal.amountCents===expected;
}
export function reviewReason(message:string,proposal:Proposal,order:OrderFacts):string|null {
  if(!explicitIntent(message,proposal,order)) return 'Customer intent or exact amount requires human verification.';
  if(proposal.action==='REFUND'&&proposal.amountCents>AUTO_REFUND_LIMIT_CENTS) return 'Refund exceeds the $25 automatic execution limit.';
  if(proposal.action==='CANCEL'&&order.paid_cents>0) return 'Paid cancellation requires approval and a full refund.';
  return null;
}
