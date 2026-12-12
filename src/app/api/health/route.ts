import { db } from '@/server/db';
import { json } from '@/server/http';
export const dynamic='force-dynamic';
const migrations=['001_foundation.sql','002_action_invariants.sql','003_agent_execution.sql','004_refund_backstop.sql'];
export async function GET(){try{const {rows}=await db().query<{ready:boolean}>("SELECT count(*) = $2::integer AS ready FROM schema_migrations WHERE name=ANY($1::text[])",[migrations,migrations.length]);return rows[0]?.ready?json({status:'ready',phase:6}):json({status:'not_ready'},503);}catch{return json({status:'not_ready'},503);}}
