'use client';
export default function ErrorPage({reset}:{error:Error & {digest?:string};reset:()=>void}){return <main className="workspace"><h1>Unable to load workspace</h1><p className="muted">Check the database connection and setup, then retry.</p><button onClick={reset}>Retry</button></main>;}
