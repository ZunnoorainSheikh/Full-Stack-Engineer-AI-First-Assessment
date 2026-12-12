/* eslint-disable @typescript-eslint/no-require-imports */
// Opt-in orchestration of the existing checks against a disposable local database.
const {spawn,spawnSync}=require('node:child_process');
const {setTimeout:delay}=require('node:timers/promises');
const dotenv=require('dotenv');
dotenv.config({path:'.env.local',quiet:true});dotenv.config({path:'.env',quiet:true});
const loopback=new Set(['localhost','127.0.0.1','[::1]']);
const npm=process.env.npm_execpath;
function run(...args){const r=spawnSync(process.execPath,[npm,...args],{stdio:'inherit',env:process.env});if(r.error)throw r.error;if(r.status!==0)throw Error(`Failed: npm ${args.join(' ')} (${r.status??r.signal})`);}
async function main(){
 if(process.env.ALLOW_LOCAL_VERIFY!=='synthetic-only')throw Error('Set ALLOW_LOCAL_VERIFY=synthetic-only; use a disposable local database only.');
 if(!npm)throw Error('Run npm run verify:local.');
 const origin=new URL(process.env.APP_ORIGIN||'');const db=new URL(process.env.DATABASE_URL||'');
 if(origin.protocol!=='http:'||!loopback.has(origin.hostname)||origin.origin!==process.env.APP_ORIGIN||!loopback.has(db.hostname)||!['postgresql:','postgres:'].includes(db.protocol))throw Error('Local HTTP origin and loopback PostgreSQL are required.');
 const port=origin.port||'80';
 // Do not accidentally run live AI or target an existing development server.
 process.env.OPENAI_API_KEY='';process.env.NEXT_TELEMETRY_DISABLED='1';
 let existing=false;try{await fetch(`${origin}/api/health`,{signal:AbortSignal.timeout(1000)});existing=true;}catch{}
 if(existing)throw Error('Stop the existing local server before running verification.');
 for(const task of ['db:setup','typecheck','lint','test:core','test','test:db','test:actions','test:agent','build'])run('run',task);
 run('exec','--','playwright','install','chromium');
 const server=spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname',origin.hostname==='[::1]'?'::1':origin.hostname,'--port',port],{stdio:'inherit',env:process.env});
 try{let ready=false;for(let i=0;i<60;i++){if(server.exitCode!==null||server.signalCode!==null)throw Error('Production server exited before readiness.');try{if((await fetch(`${origin}/api/health`,{signal:AbortSignal.timeout(1500)})).ok){ready=true;break;}}catch{}await delay(1000);}if(!ready)throw Error('Production server did not become ready.');run('run','test:review');console.log('PASS: local database, production build and browser verification. Real AI/deployed checks are separate.');}finally{server.kill();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
