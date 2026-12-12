import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool,type PoolClient} from 'pg';
import {databaseUrl} from './config';
async function expectCode(client:PoolClient,sql:string,args:unknown[],code:string){
  await client.query('SAVEPOINT expected_failure');
  try{await assert.rejects(client.query(sql,args),(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===code);}
  finally{await client.query('ROLLBACK TO SAVEPOINT expected_failure');await client.query('RELEASE SAVEPOINT expected_failure');}
}
async function main(){const pool=new Pool({connectionString:databaseUrl()});try{const c=await pool.connect();try{
  await c.query('BEGIN');
  const customer=randomUUID(),other=randomUUID(),request=randomUUID(),order=String(Date.now());
  await c.query('INSERT INTO customers(id,name,email) VALUES($1,$2,$3),($4,$5,$6)',[customer,'DB test',`${customer}@example.test`,other,'Other',`${other}@example.test`]);
  await c.query("INSERT INTO orders(id,customer_id,description,total_cents,paid_cents,status) VALUES($1,$2,'Test',1500,1500,'DELIVERED')",[order,customer]);
  await c.query("INSERT INTO support_requests(id,customer_id,message) VALUES($1,$2,'test')",[request,customer]);
  const sql='INSERT INTO refunds(order_id,customer_id,request_id,amount_cents) VALUES($1,$2,$3,$4)';
  await expectCode(c,sql,[order,customer,request,0],'23514');
  await expectCode(c,sql,[order,other,request,1500],'23503');
  await expectCode(c,sql,[order,customer,request,1501],'23514');
  await c.query(sql,[order,customer,request,1500]);
  await expectCode(c,'UPDATE refunds SET amount_cents=1 WHERE order_id=$1',[order],'23514');
  await expectCode(c,sql,[order,customer,request,1500],'23505');
  const rows=await c.query('SELECT count(*)::int AS count FROM refunds WHERE order_id=$1',[order]);assert.equal(rows.rows[0].count,1);
  console.log('PASS: positive amount, payment ceiling, immutable ledger, ownership FKs, unique refund per order.');
}finally{await c.query('ROLLBACK');c.release();}}finally{await pool.end();}}
main().catch(e=>{console.error(e);process.exitCode=1;});
