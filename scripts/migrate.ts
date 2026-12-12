import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { databaseUrl } from './config';
async function main() {
  const pool = new Pool({connectionString:databaseUrl()});
  try {
    const client = await pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock(718251901)');
      await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
      for (const name of (await readdir('db/migrations')).filter(n=>/^\d+.*\.sql$/.test(n)).sort()) {
        const sql = await readFile(`db/migrations/${name}`,'utf8');
        const checksum = createHash('sha256').update(sql).digest('hex');
        const found = await client.query('SELECT checksum FROM schema_migrations WHERE name=$1',[name]);
        if(found.rowCount) { if(found.rows[0].checksum !== checksum) throw new Error(`Migration changed: ${name}`); continue; }
        await client.query('BEGIN');
        try { await client.query(sql); await client.query('INSERT INTO schema_migrations(name,checksum) VALUES($1,$2)',[name,checksum]); await client.query('COMMIT'); console.log(`Applied ${name}`); }
        catch(error) { await client.query('ROLLBACK'); throw error; }
      }
    } finally { client.release(true); }
  } finally { await pool.end(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
