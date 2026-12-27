export interface StreamEvent { event: string; data: string }

export function createEventDecoder(emit:(event:StreamEvent)=>void) {
  const decoder=new TextDecoder();
  let pending='', event='message', data:string[] = [], size=0, skipLF=false;
  const line=(s:string)=>{
    if(!s){if(data.length)emit({event,data:data.join('\n')});data=[];event='message';size=0;return;}
    if(s.startsWith(':'))return;
    const cut=s.indexOf(':'); const k=cut<0?s:s.slice(0,cut); const v=cut<0?'':s.slice(cut+1).replace(/^ /,'');
    if(k==='event')event=v;
    if(k==='data') {size+=v.length;if(size>1_500_000)throw new Error('Příliš dlouhá zpráva streamu.');data.push(v);}
  };
  return(chunk:Uint8Array)=>{
    let text=decoder.decode(chunk,{stream:true});
    if(skipLF&&text.length){if(text[0]==='\n')text=text.slice(1);skipLF=false;}
    pending+=text;
    let pos=0;
    for(const eol of pending.matchAll(/\r\n|\r|\n/g)) {
      line(pending.slice(pos,eol.index));pos=eol.index+eol[0].length;
      skipLF=eol[0]==='\r'&&pos===pending.length;
    }
    pending=pending.slice(pos);
    if(pending.length>1_500_000)throw new Error('Příliš dlouhý řádek streamu.');
  };
}
