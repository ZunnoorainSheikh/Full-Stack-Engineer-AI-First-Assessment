import 'server-only';
import { z } from 'zod';
const schema=z.object({DATABASE_URL:z.string().min(1),APP_ORIGIN:z.url().refine(v=>new URL(v).origin===v,'Use an origin without trailing slash or path'),SESSION_SECRET:z.string().min(32)});
export function env(){return schema.parse({DATABASE_URL:process.env.DATABASE_URL,APP_ORIGIN:process.env.APP_ORIGIN,SESSION_SECRET:process.env.SESSION_SECRET});}
