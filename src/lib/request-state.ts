export type RequestResult={requestId:string;status:string;reason:string|null};
/** Poll only unresolved cases. The server owns every transition. */
export function shouldPoll(status:string|undefined):boolean{return status==='PROCESSING'||status==='RECEIVED'||status==='ESCALATED';}
