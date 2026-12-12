import { currentUser } from '@/server/auth';
import { failure,json,HttpError } from '@/server/http';
export async function GET(){try{const user=await currentUser();if(!user)throw new HttpError(401,'UNAUTHENTICATED','Sign in first.');return json({user});}catch(e){return failure(e);}}
