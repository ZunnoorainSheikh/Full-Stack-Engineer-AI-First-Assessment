import 'server-only';
import { Pool, type PoolClient } from 'pg';
import { env } from './env';
const globalDb=globalThis as typeof globalThis & {supportPool?:Pool};
export function db(){
  if(!globalDb.supportPool){const pool=new Pool({connectionString:env().DATABASE_URL,max:10,connectionTimeoutMillis:5000,idleTimeoutMillis:30000});pool.on('error',()=>console.error('Idle database connection failed'));globalDb.supportPool=pool;}
  return globalDb.supportPool;
}
export async function transaction<T>(fn:(client:PoolClient)=>Promise<T>):Promise<T>{
  const client=await db().connect();
  try{await client.query('BEGIN');const result=await fn(client);await client.query('COMMIT');return result;}
  catch(error){await client.query('ROLLBACK');throw error;}
  finally{client.release();}
}
