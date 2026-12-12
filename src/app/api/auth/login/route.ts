import { z } from 'zod';
import { authenticate,COOKIE,cookieOptions,createSession,revokeSession } from '@/server/auth';
import { assertOrigin,readJson,failure,json,HttpError } from '@/server/http';
export const runtime='nodejs';
export async function POST(req:Request){try{assertOrigin(req);const parsed=z.object({email:z.email().max(254),password:z.string().min(1).max(128)}).strict().safeParse(await readJson(req));if(!parsed.success)throw new HttpError(400,'INVALID_INPUT','Invalid sign-in details.');const user=await authenticate(parsed.data.email,parsed.data.password);await revokeSession();const token=await createSession(user.id);const res=json({user});res.cookies.set(COOKIE,token,cookieOptions());return res;}catch(e){return failure(e);}}
