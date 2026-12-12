'use client';
import {useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {useRouter} from 'next/navigation';
export default function Logout(){const router=useRouter();const qc=useQueryClient();const [busy,setBusy]=useState(false);const [error,setError]=useState(false);async function logout(){setBusy(true);setError(false);try{const res=await fetch('/api/auth/logout',{method:'POST'});if(!res.ok)throw new Error();qc.clear();router.replace('/login');router.refresh();}catch{setError(true);}finally{setBusy(false);}}return <div><button className="secondary" disabled={busy} onClick={logout}>{busy?'Signing out…':'Sign out'}</button>{error&&<p role="alert" className="error">Sign-out failed.</p>}</div>;}
