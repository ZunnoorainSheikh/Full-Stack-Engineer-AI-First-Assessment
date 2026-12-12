import {z} from 'zod';
import {requireRole} from '@/server/auth';
import {db} from '@/server/db';
import {assertOrigin,readJson,json,failure,HttpError} from '@/server/http';
import {AgentError,startRun,processRun,recoverInterruptedRuns} from '@/server/agent-store';
import {openAIModel} from '@/server/agent-model';
export const runtime='nodejs';
export const maxDuration=90;
export async function POST(req:Request){try{
  assertOrigin(req);const user=await requireRole('CUSTOMER');if(!user.customer_id)throw new HttpError(403,'FORBIDDEN','Customer identity required.');
  const body=z.object({message:z.string().trim().min(1).max(4000),submissionKey:z.uuid()}).strict().safeParse(await readJson(req));if(!body.success)throw new HttpError(400,'INVALID_INPUT','Provide a message and UUID submissionKey.');
  const key=process.env.OPENAI_API_KEY?.trim();const model=process.env.OPENAI_MODEL?.trim()||'gpt-4.1-mini';
  await recoverInterruptedRuns(db(),user.customer_id);
  const started=await startRun(db(),user.customer_id,body.data.message,body.data.submissionKey,model);
  if('existing' in started)return json(started.existing,started.existing.status==='PROCESSING'?202:200);
  const deadline=Date.now()+55000;
  const provider=key?openAIModel(model,key,deadline):async()=>{throw new Error('OPENAI_NOT_CONFIGURED');};
  const result=await processRun(db(),started.run,provider,deadline);return json(result,201);
}catch(e){if(e instanceof AgentError)return failure(new HttpError(e.code==='RATE_LIMIT'?429:e.code==='KEY_CONFLICT'?409:404,e.code,e.message));return failure(e);}}
