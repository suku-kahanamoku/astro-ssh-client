import {useCallback,useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
import {useClient} from '../../core/connection';
import type {TerminalFrame} from './protocol';

type Phase='idle'|'connecting'|'connected'|'disconnected';
export function useTerminal(project:string, canAttach:boolean, render:(frame:TerminalFrame)=>void) {
  const client=useClient();
  const [phase,setPhase]=useState<Phase>('idle'),[error,setError]=useState<string>();
  const active=useRef<string|null>(null), controller=useRef<AbortController|null>(null), ready=useRef(false), busy=useRef(false), epoch=useRef(0), mounted=useRef(true);
  const inputBuffer=useRef(''), inputTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined), pending=useRef(Promise.resolve()), resizeTimer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const stopStream=useCallback(()=>{
    ready.current=false;epoch.current++;
    controller.current?.abort();controller.current=null;
    if(inputTimer.current)clearTimeout(inputTimer.current);inputTimer.current=undefined;inputBuffer.current='';
    if(resizeTimer.current)clearTimeout(resizeTimer.current);resizeTimer.current=undefined;
    pending.current=Promise.resolve();
  },[]);

  const stream=useCallback((id:string)=>{
    stopStream(); const c=new AbortController(); controller.current=c; setPhase('connecting');
    void client.terminalStream(project,id,c.signal,frame=>{
      if(c.signal.aborted||!mounted.current)return;
      if(frame.event==='ready'){ready.current=true;setPhase('connected');render({type:'reset'});}
      else if(frame.event==='replay-done')render({type:'replay-done'});
      else if(frame.event==='output'||frame.event==='replay'){
        const data:unknown=JSON.parse(frame.data);
        if(typeof data==='string')render({type:frame.event,data});
      }
    }).catch(e=>{if(!c.signal.aborted&&mounted.current)setError((e as Error).message);})
    .finally(()=>{if(controller.current!==c||!mounted.current)return;stopStream();setPhase('disconnected');});
  },[client,project,render,stopStream]);

  useEffect(()=>{
    mounted.current=true;
    const sub=AppState.addEventListener('change',state=>{
      if(state!=='active'){stopStream();if(active.current)setPhase('disconnected');}
      else if(active.current&&canAttach)stream(active.current);
    });
    if(canAttach&&active.current&&AppState.currentState==='active')stream(active.current);
    if(!canAttach&&active.current){stopStream();setPhase('disconnected');}
    return ()=>{mounted.current=false;sub.remove();stopStream();};
  },[stopStream,stream,canAttach]);

  async function open(){
    if(busy.current||!canAttach)return;busy.current=true;setError(undefined);setPhase('connecting');
    try {const result=await client.openTerminal(project);if(!mounted.current)return;active.current=result.id;if(AppState.currentState==='active')stream(result.id);}
    catch(e){if(mounted.current){setError((e as Error).message);setPhase('disconnected');}}
    finally{busy.current=false;}
  }
  async function close(){
    const id=active.current;if(!id||busy.current)return;busy.current=true;setError(undefined);
    try {await client.terminalClose(project,id);if(!mounted.current)return;active.current=null;stopStream();setPhase('idle');render({type:'reset'});}
    catch(e){if(mounted.current)setError((e as Error).message);}
    finally{busy.current=false;}
  }
  function flush(){
    const id=active.current,version=epoch.current,data=inputBuffer.current;inputBuffer.current='';inputTimer.current=undefined;
    if(!id||!data||!ready.current)return;
    pending.current=pending.current.then(async()=>{
      if(epoch.current===version&&ready.current)await client.terminalInput(project,id,data);
    }).catch(e=>{if(epoch.current!==version||!mounted.current)return;setError((e as Error).message);stopStream();setPhase('disconnected');});
  }
  function input(data:string){
    if(!ready.current||!data||data.length>65536)return;
    if(inputBuffer.current.length+data.length>65536){if(inputTimer.current)clearTimeout(inputTimer.current);flush();}
    inputBuffer.current+=data;
    if(!inputTimer.current)inputTimer.current=setTimeout(flush,32);
  }
  function resize(rows:number,cols:number){
    const id=active.current;if(!id||!ready.current)return;
    if(resizeTimer.current)clearTimeout(resizeTimer.current);
    resizeTimer.current=setTimeout(()=>{if(active.current===id&&ready.current)void client.terminalResize(project,id,rows,cols).catch(e=>{if(mounted.current)setError((e as Error).message);});},180);
  }
  return {phase,error,open,close,input,resize,canClose:!!active.current};
}
