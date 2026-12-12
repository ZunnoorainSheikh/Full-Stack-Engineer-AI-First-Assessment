/* eslint-disable @typescript-eslint/no-require-imports */
// Runs in the deployment container only. Do not log secret values.
const dotenv = require('dotenv');
dotenv.config({path: '.env.local', quiet: true});
dotenv.config({path: '.env', quiet: true});
const problems = [];
for (const name of ['DATABASE_URL', 'APP_ORIGIN', 'SESSION_SECRET', 'DEMO_PASSWORD', 'OPENAI_API_KEY']) {
  if (!process.env[name]?.trim()) problems.push(`${name} is required`);
}
try {
  const u = new URL(process.env.DATABASE_URL || '');
  if (!['postgres:', 'postgresql:'].includes(u.protocol)) throw Error();
} catch { problems.push('DATABASE_URL must be a PostgreSQL URL'); }
try {
  const u = new URL(process.env.APP_ORIGIN || '');
  if (u.origin !== process.env.APP_ORIGIN || u.protocol !== 'https:') throw Error();
} catch { problems.push('APP_ORIGIN must be the exact public HTTPS origin, without trailing slash'); }
const secret = process.env.SESSION_SECRET || '';
if (secret.length < 32 || /replace-with|ci-only|example|placeholder/i.test(secret)) problems.push('SESSION_SECRET must be a new random secret of at least 32 characters');
if ((process.env.DEMO_PASSWORD || '').length < 12 || (process.env.DEMO_PASSWORD || '').length > 128) problems.push('DEMO_PASSWORD must have 12–128 characters');
const key = process.env.OPENAI_API_KEY || '';
if (/^(your_|replace|placeholder)/i.test(key)) problems.push('OPENAI_API_KEY must be a real server-side key');
const port = Number(process.env.PORT || '3000');
if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT must be a valid TCP port');
if (problems.length) { console.error('Deployment configuration invalid:\n' + problems.map(p => `- ${p}`).join('\n')); process.exitCode = 1; }
else console.log('Deployment configuration passed (presence and format only; connectivity not checked).');
