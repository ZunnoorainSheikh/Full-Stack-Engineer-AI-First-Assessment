import { COOKIE,cookieOptions,revokeSession } from '@/server/auth';
import { assertOrigin,failure,json } from '@/server/http';
export async function POST(req:Request){try{assertOrigin(req);await revokeSession();const res=json({ok:true});res.cookies.set(COOKIE,'',{...cookieOptions(),maxAge:0});return res;}catch(e){return failure(e);}}
