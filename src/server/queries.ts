import 'server-only';
import { db } from './db';
import type { Identity } from './auth';
export type Order={id:string;description:string;total_cents:number;paid_cents:number;status:string;refunded_cents:number};
export type CaseSummary={id:string;message:string;status:string;decision_reason:string|null;created_at:Date;customer_name:string};
export async function listOwnedOrders(user:Identity){if(user.role!=='CUSTOMER'||!user.customer_id)throw new Error('Customer identity required');return (await db().query<Order>('SELECT o.id::text,o.description,o.total_cents,o.paid_cents,o.status,COALESCE(r.amount_cents,0) AS refunded_cents FROM orders o LEFT JOIN refunds r ON r.order_id=o.id WHERE o.customer_id=$1 ORDER BY o.id',[user.customer_id])).rows;}
export async function listCases(user:Identity){if(user.role!=='REVIEWER')throw new Error('Reviewer identity required');return (await db().query<CaseSummary>('SELECT s.id,s.message,s.status,s.decision_reason,s.created_at,c.name AS customer_name FROM support_requests s JOIN customers c ON c.id=s.customer_id ORDER BY s.created_at DESC LIMIT 100')).rows;}
