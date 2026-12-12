import 'server-only';
import { randomBytes,createHmac } from 'node:crypto';
import { cookies } from 'next/headers';
import { db } from './db';
import { env } from './env';
import { HttpError } from './http';
import { verifyPassword } from './password';
export type Role='CUSTOMER'|'REVIEWER';
export type Identity={id:string;email:string;name:string;role:Role;customer_id:string|null};
export const COOKIE='support_session';
const lifetime=60*60*12;
const digest=(token:string)=>createHmac('sha256',env().SESSION_SECRET).update(token).digest('hex');
const validToken=(token:string|undefined):token is string=>!!token&&/^[0-9a-f]{64}$/.test(token);
export function cookieOptions(){return {httpOnly:true,sameSite:'lax' as const,secure:env().APP_ORIGIN.startsWith('https://'),path:'/',maxAge:lifetime};}
// Valid dummy hash to avoid skipping the password KDF for nonexistent users.
const dummyHash=`scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;
export async function authenticate(email:string,password:string){
  const {rows}=await db().query<Identity & {password_hash:string;active:boolean}>('SELECT id,email,name,role,customer_id,password_hash,active FROM users WHERE email=$1',[email.toLowerCase()]);
  const row=rows[0]; const ok=await verifyPassword(password,row?.password_hash??dummyHash);
  if(!row||!row.active||!ok)throw new HttpError(401,'INVALID_CREDENTIALS','Invalid email or password.');
  const user:Identity={id:row.id,email:row.email,name:row.name,role:row.role,customer_id:row.customer_id};
  return user;
}
export async function createSession(userId:string){const token=randomBytes(32).toString('hex');await db().query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+($3::integer * interval '1 second'))",[digest(token),userId,lifetime]);return token;}
export async function currentUser():Promise<Identity|null>{const token=(await cookies()).get(COOKIE)?.value;if(!validToken(token))return null;const {rows}=await db().query<Identity>('SELECT u.id,u.email,u.name,u.role,u.customer_id FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active',[digest(token)]);return rows[0]??null;}
export async function requireRole(role:Role){const user=await currentUser();if(!user)throw new HttpError(401,'UNAUTHENTICATED','Sign in first.');if(user.role!==role)throw new HttpError(403,'FORBIDDEN','You do not have permission.');return user;}
export async function revokeSession(){const token=(await cookies()).get(COOKIE)?.value;if(validToken(token))await db().query('DELETE FROM sessions WHERE token_hash=$1',[digest(token)]);}
