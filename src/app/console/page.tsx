import {redirect} from 'next/navigation';
import {currentUser} from '@/server/auth';
import {listOwnedOrders} from '@/server/queries';
import Logout from '@/components/logout';
import RequestForm from '@/components/request-form';
import ReviewConsole from '@/components/review-console';
import {recoverInterruptedRuns} from '@/server/agent-store';
import {db} from '@/server/db';
export const dynamic='force-dynamic';
const money=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export default async function Console(){const user=await currentUser();if(!user)redirect('/login');const reviewer=user.role==='REVIEWER';if(!reviewer)await recoverInterruptedRuns(db(),user.customer_id??undefined);const orders=reviewer?[]:await listOwnedOrders(user);return <><header className="topbar"><div><strong>Support Operations</strong><span className="muted role">{reviewer?'Reviewer':'Customer'}</span></div><div className="identity"><span>{user.name}</span><Logout/></div></header>{reviewer?<ReviewConsole/>:<main className="workspace"><p className="eyebrow">SUPPORT OPERATIONS</p><h1>Your orders</h1><p className="muted">Order details are scoped to your authenticated customer account.</p><RequestForm/><section className="panel"><h2>Order history</h2><div className="table-wrap"><table><thead><tr><th>Order</th><th>Item</th><th>Status</th><th>Total</th><th>Paid</th><th>Refunded</th></tr></thead><tbody>{orders.map(o=><tr key={o.id}><td>#{o.id}</td><td>{o.description}</td><td><span className="status">{o.status}</span></td><td>{money(o.total_cents)}</td><td>{money(o.paid_cents)}</td><td>{money(o.refunded_cents)}</td></tr>)}</tbody></table></div>{!orders.length&&<p className="empty">No orders.</p>}</section></main>}</>;}
