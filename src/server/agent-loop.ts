/** Provider-neutral loop: tools are selected by the model, not by the application. */
export type ModelCall={id:string;name:string;arguments:string};
export type Turn={calls:ModelCall[];text:string|null;responseId:string;finishReason:string};
export type HistoryEntry={turn:Turn;results:{id:string;value:unknown}[]};
export type Model=(message:string,history:HistoryEntry[])=>Promise<Turn>;
export type ToolResult={value:unknown;terminal:boolean};
export const MAX_TURNS=6;
export const MAX_CALLS=12;
export async function runLoop(input:{message:string;model:Model;invoke:(call:ModelCall,skip:boolean)=>Promise<ToolResult>;recordTurn:(turn:Turn,index:number)=>Promise<void>;deadline:number}){
  const history:HistoryEntry[]=[];let callCount=0;
  for(let step=0;step<MAX_TURNS;step++){
    if(Date.now()>=input.deadline)return 'TIME_BUDGET';
    const turn=await input.model(input.message,history);
    await input.recordTurn(turn,step+1);
    if(!turn.calls.length)return 'NO_ACTION';
    const results:HistoryEntry['results']=[];let terminal=false;
    for(const call of turn.calls){
      // MODEL_TURN already records the full batch; do not create unbounded tool rows.
      if(callCount>=MAX_CALLS)return terminal?'DECISION_RECORDED':'TURN_LIMIT';
      if(Date.now()>=input.deadline)return terminal?'DECISION_RECORDED':'TIME_BUDGET';
      callCount++;
      const result=await input.invoke(call,terminal);
      results.push({id:call.id,value:result.value});terminal ||= result.terminal;
    }
    history.push({turn,results});
    // Stop after a committed decision; never allow a second model-directed mutation.
    if(terminal)return 'DECISION_RECORDED';
    if(callCount>=MAX_CALLS)return 'TURN_LIMIT';
  }
  return 'TURN_LIMIT';
}
