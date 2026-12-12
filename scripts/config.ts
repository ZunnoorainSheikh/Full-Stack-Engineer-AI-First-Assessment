import dotenv from 'dotenv';
import { z } from 'zod';
dotenv.config({path:'.env.local',quiet:true});
dotenv.config({path:'.env',quiet:true});
export function databaseUrl() { return z.string().min(1).parse(process.env.DATABASE_URL); }
