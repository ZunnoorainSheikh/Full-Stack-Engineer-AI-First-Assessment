import {z} from 'zod';
import {requireRole} from '@/server/auth';
import {db} from '@/server/db';
import {json,failure,HttpError} from '@/server/http';
import {AgentError,getRequest,recoverInterruptedRuns} from '@/server/agent-store';
export const runtime='nodejs';
export async function GET(_req:Request,context:{params:Promise<{id:string}>}){try{const user=await requireRole('CUSTOMER');if(!user.customer_id)throw new HttpError(403,'FORBIDDEN','Customer identity required.');const id=z.uuid().safeParse((await context.params).id);if(!id.success)throw new HttpError(400,'INVALID_INPUT','Invalid request ID.');await recoverInterruptedRuns(db(),user.customer_id);return json(await getRequest(db(),id.data,user.customer_id));}catch(e){if(e instanceof AgentError)return failure(new HttpError(404,e.code,e.message));return failure(e);}}
