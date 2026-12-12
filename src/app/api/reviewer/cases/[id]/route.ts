import {z} from 'zod';
import {requireRole} from '@/server/auth';
import {reviewDetail} from '@/server/review-queries';
import {json,failure,HttpError} from '@/server/http';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(_req:Request,context:{params:Promise<{id:string}>}){try{await requireRole('REVIEWER');const id=z.uuid().safeParse((await context.params).id);if(!id.success)throw new HttpError(400,'INVALID_INPUT','Invalid case ID.');const detail=await reviewDetail(id.data);if(!detail)throw new HttpError(404,'NOT_FOUND','Case not found.');return json(detail);}catch(e){return failure(e);}}
