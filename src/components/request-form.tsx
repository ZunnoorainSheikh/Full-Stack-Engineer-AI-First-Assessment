'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {useQuery} from '@tanstack/react-query';
import {shouldPoll,type RequestResult} from '@/lib/request-state';
export default function RequestForm(){
  const router=useRouter();const [message,setMessage]=useState('');const [pending,setPending]=useState(false);const [result,setResult]=useState<RequestResult|null>(null);const [error,setError]=useState('');const submission=useRef<{message:string;key:string}|null>(null);const busy=useRef(false);
  const id=result?.requestId;
  const query=useQuery({queryKey:['customer-request',id],enabled:!!id&&shouldPoll(result?.status),queryFn:async({signal})=>{const response=await fetch(`/api/requests/${encodeURIComponent(id!)}`,{signal,cache:'no-store'});if(!response.ok)throw new Error('Unable to refresh request status.');return response.json() as Promise<RequestResult>;},refetchInterval:q=>shouldPoll(q.state.data?.status??result?.status)?3000:false,refetchOnWindowFocus:true});
  const current=query.data??result;
  const last=useRef<string|null>(null);
  useEffect(()=>{if(!current)return;const marker=`${current.requestId}:${current.status}`;if(last.current!==marker){last.current=marker;router.refresh();}},[current,router]);
  const processing=current?.status==='PROCESSING'||current?.status==='RECEIVED';
  async function send(e:FormEvent<HTMLFormElement>){e.preventDefault();if(busy.current||processing)return;const text=message.trim();if(!text)return;busy.current=true;setPending(true);setError('');setResult(null);
    if(submission.current?.message!==text)submission.current={message:text,key:crypto.randomUUID()};
    try{const response=await fetch('/api/requests',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:text,submissionKey:submission.current.key})});const data=await response.json();if(!response.ok){setError(data.error?.message??'Request could not be submitted. Retry with the same message.');return;}setResult(data);submission.current=null;setMessage('');}catch{setError('Connection interrupted. Retry the same message to retrieve its existing request.');}finally{busy.current=false;setPending(false);}
  }
  return <section className="panel request-panel"><h2>Request support</h2><p className="muted">Describe what you need and include your order number. Financial actions use a simulated ledger.</p><form className="form" onSubmit={send}><label>Your request<textarea rows={3} maxLength={4000} required disabled={pending||processing} value={message} onChange={e=>setMessage(e.target.value)} placeholder="I want a refund for order 1043."/></label><button disabled={pending||processing||!message.trim()} type="submit">{pending||processing?'Processing request…':'Submit request'}</button></form>{error&&<p role="alert" className="error">{error}</p>}{current&&<div role="status"><strong>{current.status}</strong><p>{current.reason??'Your request is still processing. Status updates automatically.'}</p><p className="muted">Request: {current.requestId}</p>{query.isError&&shouldPoll(current.status)&&<p className="muted">Status refresh failed. Retrying automatically.</p>}</div>}</section>;
}
