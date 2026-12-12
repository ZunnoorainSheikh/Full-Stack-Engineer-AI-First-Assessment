import {test,expect,type Page,type Route} from '@playwright/test';
import {randomUUID,randomInt} from 'node:crypto';
import {Pool} from 'pg';
import {databaseUrl} from '../scripts/config';
import {proposeAction} from '../src/server/actions';
const pool=new Pool({connectionString:databaseUrl()});
const baseURL=process.env.APP_ORIGIN??'http://localhost:3000';
const ids:string[]=[];const orders:string[]=[];
async function fixture(){
  const customer=(await pool.query<{id:string}>("SELECT id FROM customers WHERE email='alex@example.test'")).rows[0];if(!customer)throw new Error('Run db:setup before reviewer tests.');
  const id=randomUUID(),runId=randomUUID(),toolCallId=randomUUID(),orderId=String(Date.now()*1000+randomInt(1000));
  ids.push(id);orders.push(orderId);
  await pool.query("INSERT INTO orders(id,customer_id,description,total_cents,paid_cents,status) VALUES($1,$2,'Browser concurrency fixture',8000,8000,'DELIVERED')",[orderId,customer.id]);
  await pool.query("INSERT INTO support_requests(id,customer_id,message,status) VALUES($1,$2,$3,'PROCESSING')",[id,customer.id,`Refund order ${orderId}`]);
  await pool.query("INSERT INTO agent_runs(id,request_id,model,status) VALUES($1,$2,'browser-test-fixture','RUNNING')",[runId,id]);
  const args={orderId,amountCents:8000,rationale:'Verified delivered order and full payment'};
  await pool.query("INSERT INTO tool_calls(id,run_id,provider_call_id,tool_name,arguments,status) VALUES($1,$2,$3,'request_refund',$4,'STARTED')",[toolCallId,runId,toolCallId,JSON.stringify(args)]);
  const outcome=await proposeAction(pool,{requestId:id,runId,toolCallId},{action:'REFUND',...args});
  expect(outcome.status).toBe('ESCALATED');expect(outcome.escalationId).toBeTruthy();
  await pool.query("UPDATE agent_runs SET status='COMPLETED',finished_at=now(),final_outcome=$2 WHERE id=$1",[runId,JSON.stringify(outcome)]);
  return {id,orderId,escalationId:outcome.escalationId!};
}
async function signIn(page:Page,email:string){await page.goto('/login');await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(process.env.DEMO_PASSWORD??'SupportDemo2026!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(/\/console$/);}
async function open(page:Page,id:string){await page.getByRole('searchbox',{name:'Search requests'}).fill(id);await page.getByTestId(`case-${id}`).click();await expect(page.getByTestId('review-status')).toHaveText('Pending');}
test.afterAll(async()=>{try{await pool.query('DELETE FROM audit_events WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM refunds WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM escalations WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM tool_calls WHERE run_id IN (SELECT id FROM agent_runs WHERE request_id=ANY($1::uuid[]))',[ids]);await pool.query('DELETE FROM agent_runs WHERE request_id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM support_requests WHERE id=ANY($1::uuid[])',[ids]);await pool.query('DELETE FROM orders WHERE id=ANY($1::bigint[])',[orders]);}finally{await pool.end();}});
test('two independent reviewers approve one escalation: one success, one conflict, both converge',async({browser})=>{
  const f=await fixture();const a=await browser.newContext({baseURL}),b=await browser.newContext({baseURL});
  try{const p1=await a.newPage(),p2=await b.newPage();await Promise.all([signIn(p1,'reviewer1@example.test'),signIn(p2,'reviewer2@example.test')]);await Promise.all([open(p1,f.id),open(p2,f.id)]);await Promise.all([p1.getByTestId('approve').click(),p2.getByTestId('approve').click()]);
    // Hold both actual browser POSTs until both have been initiated; no mocking of server responses.
    let release!:()=>void;const gate=new Promise<void>(r=>{release=r;});let arrived=0;const pattern=`**/api/escalations/${f.escalationId}/decision`;
    const handler=async(route:Route)=>{if(++arrived===2)release();await gate;await route.continue();};
    await Promise.all([p1.route(pattern,handler),p2.route(pattern,handler)]);
    const results=Promise.all([p1.waitForResponse(r=>r.url().endsWith(`/api/escalations/${f.escalationId}/decision`)&&r.request().method()==='POST'),p2.waitForResponse(r=>r.url().endsWith(`/api/escalations/${f.escalationId}/decision`)&&r.request().method()==='POST')]);
    await Promise.all([p1.getByTestId('confirm-decision').click(),p2.getByTestId('confirm-decision').click()]);const responses=await results;
    expect(responses.map(r=>r.status()).sort()).toEqual([200,409]);
    const loser=responses[0].status()===409?p1:p2;await expect(loser.getByRole('alert')).toContainText('already been decided');
    for(const p of [p1,p2]){await expect(p.getByTestId('review-status')).toHaveText('Approved');await expect(p.getByTestId('approve')).toHaveCount(0);await expect(p.getByTestId(`case-${f.id}`)).toContainText('Approved & executed');}
    expect((await pool.query('SELECT count(*)::int AS n FROM refunds WHERE order_id=$1',[f.orderId])).rows[0].n).toBe(1);
    expect((await pool.query("SELECT count(*)::int AS n FROM audit_events WHERE request_id=$1 AND event_type='REVIEW_APPROVED'",[f.id])).rows[0].n).toBe(1);
  }finally{await Promise.all([a.close(),b.close()]);}
});
test('reject proposal and prevent customer access to reviewer data',async({browser})=>{
  const f=await fixture();const a=await browser.newContext({baseURL}),b=await browser.newContext({baseURL});try{const reviewer=await a.newPage(),customer=await b.newPage();await Promise.all([signIn(reviewer,'reviewer1@example.test'),signIn(customer,'alex@example.test')]);await open(reviewer,f.id);await reviewer.getByTestId('reject').click();await reviewer.getByLabel('Reviewer note (optional)').fill('No authorized refund requested');await reviewer.getByTestId('confirm-decision').click();await expect(reviewer.getByTestId('review-status')).toHaveText('Rejected');expect((await pool.query('SELECT count(*)::int AS n FROM refunds WHERE order_id=$1',[f.orderId])).rows[0].n).toBe(0);expect((await customer.request.get('/api/reviewer/cases')).status()).toBe(403);expect((await customer.request.get(`/api/reviewer/cases/${f.id}`)).status()).toBe(403);}finally{await Promise.all([a.close(),b.close()]);}
});

test('HTTP boundaries deny unauthenticated, cross-origin, spoofed and malformed decisions',async({browser})=>{
  const f=await fixture();const r=await browser.newContext({baseURL}),c=await browser.newContext({baseURL}),guest=await browser.newContext({baseURL});
  try{
    const reviewer=await r.newPage(),customer=await c.newPage();
    await Promise.all([signIn(reviewer,'reviewer1@example.test'),signIn(customer,'alex@example.test')]);
    const endpoint=`/api/escalations/${f.escalationId}/decision`;
    const data={decision:'APPROVE',note:''};
    const headers={origin:baseURL,'content-type':'application/json'};
    expect((await guest.request.post(endpoint,{headers,data})).status()).toBe(401);
    expect((await c.request.post(endpoint,{headers,data})).status()).toBe(403);
    expect((await r.request.post(endpoint,{headers:{...headers,origin:'https://untrusted.invalid'},data})).status()).toBe(403);
    expect((await r.request.post(endpoint,{headers,data:{...data,amountCents:1,orderId:f.orderId}})).status()).toBe(400);
    expect((await r.request.post(endpoint,{headers,data:{decision:'APPROVE',note:'x'.repeat(9000)}})).status()).toBe(413);
    expect((await r.request.post(endpoint,{headers,data:'{broken'})).status()).toBe(400);
    expect((await r.request.get('/api/reviewer/cases/not-a-uuid')).status()).toBe(400);
    expect((await r.request.post('/api/requests',{headers,data:{message:'Refund order 1043',submissionKey:randomUUID()}})).status()).toBe(403);
    expect((await pool.query('SELECT status FROM escalations WHERE id=$1',[f.escalationId])).rows[0].status).toBe('PENDING');
    expect((await pool.query('SELECT count(*)::int AS n FROM refunds WHERE order_id=$1',[f.orderId])).rows[0].n).toBe(0);
  }finally{await Promise.all([r.close(),c.close(),guest.close()]);}
});
