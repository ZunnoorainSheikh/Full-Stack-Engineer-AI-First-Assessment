import { Pool } from 'pg';
import { z } from 'zod';
import { databaseUrl } from './config';
import { hashPassword } from '../src/server/password';
async function main() {
  const password=z.string().min(12).max(128).parse(process.env.DEMO_PASSWORD);
  const pool=new Pool({connectionString:databaseUrl()});
  try {
    const hash=await hashPassword(password);
    const c=await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT pg_advisory_xact_lock(718251902)');
      const a='10000000-0000-4000-8000-000000000001', b='10000000-0000-4000-8000-000000000002';
      await c.query("INSERT INTO customers(id,name,email) VALUES($1,'Alex Morgan','alex@example.test'),($2,'Sam Chen','sam@example.test') ON CONFLICT(id) DO NOTHING",[a,b]);
      for(const [email,name,role,customer] of [['alex@example.test','Alex Morgan','CUSTOMER',a],['sam@example.test','Sam Chen','CUSTOMER',b],['reviewer1@example.test','Reviewer One','REVIEWER',null],['reviewer2@example.test','Reviewer Two','REVIEWER',null]]) {
        await c.query('INSERT INTO users(email,name,role,customer_id,password_hash) VALUES($1,$2,$3,$4,$5) ON CONFLICT(email) DO NOTHING',[email,name,role,customer,hash]);
      }
      const orders=[[1043,a,'Notebook set',1500,1500,'DELIVERED'],[1044,a,'Desk lamp',8000,8000,'DELIVERED'],[1045,a,'Travel bag',4500,4500,'SHIPPED'],[1046,a,'Pen set',1800,0,'UNSHIPPED'],[1047,a,'Desk organizer',3500,3500,'UNSHIPPED'],[1048,a,'Water bottle',2000,2000,'DELIVERED'],[1049,b,'Canvas tote',1500,1500,'DELIVERED'],[1050,a,'Concurrency fixture A',1500,1500,'DELIVERED'],[1051,a,'Concurrency fixture B',8000,8000,'DELIVERED'],[1052,a,'Cancellation fixture',2200,2200,'UNSHIPPED']];
      for(const order of orders) await c.query('INSERT INTO orders(id,customer_id,description,total_cents,paid_cents,status) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(id) DO NOTHING',order);
      const request='20000000-0000-4000-8000-000000000001';
      await c.query("INSERT INTO support_requests(id,customer_id,message,status,decision_reason) VALUES($1,$2,'Refund order 1048','EXECUTED','Historical synthetic fixture; already refunded') ON CONFLICT(id) DO NOTHING",[request,a]);
      const r=await c.query('INSERT INTO refunds(order_id,customer_id,request_id,amount_cents) VALUES(1048,$1,$2,2000) ON CONFLICT(order_id) DO NOTHING RETURNING id',[a,request]);
      if(r.rowCount) await c.query("INSERT INTO audit_events(request_id,order_id,event_type,details) VALUES($1,1048,'SEED_REFUND',$2)",[request,JSON.stringify({amount_cents:2000,synthetic:true})]);
      await c.query('COMMIT'); console.log('Seed complete. Existing records and passwords preserved.');
    } catch(e){await c.query('ROLLBACK');throw e;} finally{c.release();}
  } finally {await pool.end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
