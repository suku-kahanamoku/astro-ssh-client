export type TerminalEvent = {type:'ready'} | {type:'input';data:string} | {type:'resize';rows:number;cols:number};
export type TerminalFrame = {type:'output'|'replay';data:string} | {type:'reset'|'replay-done'|'focus'};
const terminalOrigin = 'https://workspace-terminal.invalid';
export const terminalDocument = `${terminalOrigin}/`;
export function isTerminalSource(source: string) {
  // Modern Android emits sourceOrigin; the legacy bridge emits the full URL.
  return source === terminalOrigin || source === terminalDocument;
}

export function parseTerminalEvent(raw:string):TerminalEvent|null {
  if (raw.length>393216) return null;
  try {
    const v=JSON.parse(raw);
    if (v?.type==='ready')return {type:'ready'};
    if(v?.type==='input'&&typeof v.data==='string'&&v.data.length>0&&v.data.length<=65536)return {type:'input',data:v.data};
    if(v?.type==='resize'&&Number.isInteger(v.rows)&&Number.isInteger(v.cols)&&v.rows>=2&&v.rows<=400&&v.cols>=2&&v.cols<=500)
      return {type:'resize',rows:v.rows,cols:v.cols};
  } catch { /* ignore malformed messages from the renderer */ }
  return null;
}
export function encodeTerminalFrame(frame:TerminalFrame){return JSON.stringify(frame);}
