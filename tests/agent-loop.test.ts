import {describe,it,expect} from 'vitest';
import {runLoop,MAX_TURNS,MAX_CALLS,type ModelCall,type Turn,type Model,type ToolResult} from '../src/server/agent-loop';
const call=(name:string,id=name):ModelCall=>({id,name,arguments:'{}'});
const turn=(...calls:ModelCall[]):Turn=>({calls,text:null,responseId:'fixture',finishReason:'tool_calls'});
const setup=(model:Model,invoke:(c:ModelCall,skip:boolean)=>Promise<ToolResult>,deadline=Date.now()+10000)=>runLoop({message:'Customer request',model,invoke,deadline,recordTurn:async()=>{}});
describe('provider-neutral agent loop (model fixtures, not live AI)',()=>{
  it('returns tool results to the next model turn and honors dynamic selection',async()=>{
    const seen:string[]=[];let n=0;
    const result=await setup(async(message,history)=>{expect(message).toBe('Customer request');n++;if(n===1)return turn(call('get_policy'));if(n===2){expect(history[0].results[0].value).toEqual({fact:'get_policy'});return turn(call('get_order'));}expect(history[1].results[0].value).toEqual({fact:'get_order'});return turn(call('request_refund'));},async c=>{seen.push(c.name);return {value:{fact:c.name},terminal:c.name==='request_refund'};});
    expect(result).toBe('DECISION_RECORDED');expect(seen).toEqual(['get_policy','get_order','request_refund']);
  });
  it('logs but skips calls after a terminal decision',async()=>{const skipped:boolean[]=[];const result=await setup(async()=>turn(call('request_refund'),call('request_cancellation')),async(_c,skip)=>{skipped.push(skip);return {value:{},terminal:!skip};});expect(result).toBe('DECISION_RECORDED');expect(skipped).toEqual([false,true]);});
  it('returns NO_ACTION on prose-only responses',async()=>{expect(await setup(async()=>turn(),async()=>{throw Error('not called');})).toBe('NO_ACTION');});
  it('bounds model turns',async()=>{let count=0;const result=await setup(async()=>{count++;return turn(call('get_order',String(count)));},async()=>({value:{},terminal:false}));expect(result).toBe('TURN_LIMIT');expect(count).toBe(MAX_TURNS);});
  it('bounds dispatch even if a provider returns many calls',async()=>{let dispatched=0;const result=await setup(async()=>turn(...Array.from({length:MAX_CALLS+2},(_,i)=>call('get_policy',String(i)))),async()=>{dispatched++;return {value:{},terminal:false};});expect(result).toBe('TURN_LIMIT');expect(dispatched).toBe(MAX_CALLS);});
  it('does not invoke the model when deadline expired',async()=>{expect(await setup(async()=>{throw Error('not called');},async()=>{throw Error('not called');},Date.now()-1)).toBe('TIME_BUDGET');});
  it('propagates provider errors for fail-closed storage reconciliation',async()=>{await expect(setup(async()=>{throw Error('provider');},async()=>({value:{},terminal:false}))).rejects.toThrow('provider');});
});
