import {z} from 'zod';
import {requireRole} from '@/server/auth';
import {db} from '@/server/db';
import {ActionError,decideEscalation} from '@/server/actions';
import {assertOrigin,readJson,json,failure,HttpError} from '@/server/http';
export const runtime='nodejs';
export async function POST(req:Request,context:{params:Promise<{id:string}>}){
  try{
    assertOrigin(req);const user=await requireRole('REVIEWER');
    const id=z.uuid().safeParse((await context.params).id);
    const body=z.object({decision:z.enum(['APPROVE','REJECT']),note:z.string().max(1000).default('')}).strict().safeParse(await readJson(req));
    if(!id.success||!body.success)throw new HttpError(400,'INVALID_INPUT','Provide a valid escalation ID and review decision.');
    const outcome=await decideEscalation(db(),user.id,id.data,body.data.decision,body.data.note);
    return json({outcome},outcome.status==='CONFLICT'||outcome.status==='BLOCKED'?409:200);
  }catch(e){if(e instanceof ActionError)return failure(new HttpError(e.code==='FORBIDDEN'?403:e.code==='NOT_FOUND'?404:e.code==='INVALID_DECISION'?400:409,e.code,e.message));return failure(e);}
}
