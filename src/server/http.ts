import 'server-only';
import { NextResponse } from 'next/server';
import { env } from './env';
export class HttpError extends Error {constructor(public status:number,public code:string,message:string){super(message);}}
export function json(data:unknown,status=200){return NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});}
export function assertOrigin(req:Request){if(req.headers.get('origin')!==env().APP_ORIGIN)throw new HttpError(403,'ORIGIN_DENIED','Request origin is not allowed.');}
export async function readJson(req:Request){if((req.headers.get('content-type')??'').split(';',1)[0].trim().toLowerCase()!=='application/json')throw new HttpError(415,'INVALID_CONTENT_TYPE','Expected JSON.');const reader=req.body?.getReader();if(!reader)throw new HttpError(400,'INVALID_JSON','Body required.');const chunks:Uint8Array[]=[];let size=0;while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw new HttpError(413,'BODY_TOO_LARGE','Body too large.');}chunks.push(value);}try{return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;}catch{throw new HttpError(400,'INVALID_JSON','Malformed JSON.');}}
export function failure(error:unknown){if(error instanceof HttpError)return json({error:{code:error.code,message:error.message}},error.status);console.error('Request failed',error instanceof Error?error.name:'unknown');return json({error:{code:'INTERNAL_ERROR',message:'The request could not be completed.'}},500);}
