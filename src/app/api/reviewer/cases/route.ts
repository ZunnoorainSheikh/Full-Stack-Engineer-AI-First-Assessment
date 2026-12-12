import {z} from 'zod';
import {requireRole} from '@/server/auth';
import {reviewQueue} from '@/server/review-queries';
import {recoverInterruptedRuns} from '@/server/agent-store';
import {db} from '@/server/db';
import {json,failure,HttpError} from '@/server/http';
import {filters} from '@/lib/review';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(req:Request){try{await requireRole('REVIEWER');const p=new URL(req.url).searchParams;const input=z.object({filter:z.enum(filters),search:z.string().max(120),page:z.coerce.number().int().min(1).max(100000)}).safeParse({filter:p.get('filter')??'ALL',search:p.get('search')??'',page:p.get('page')??1});if(!input.success)throw new HttpError(400,'INVALID_FILTER','Invalid queue filters.');await recoverInterruptedRuns(db());return json(await reviewQueue(input.data.filter,input.data.search.trim(),input.data.page));}catch(e){return failure(e);}}
