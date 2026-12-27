export interface Credentials { origin: string; username: string; password: string }
export interface Project { id: string; name: string; relative: string; directory: string }
export type Status = 'busy' | 'retry' | 'idle';
export interface Session { id: string; title: string; directory: string; time?: { created?: number; updated?: number } }
export interface SessionRow extends Session { projectId: string; projectName: string; status: Status }
export interface Message { info: {id:string;role:string;modelID?:string;time?:{created?:number};error?:unknown}; parts: Record<string,unknown>[] }
export interface Permission { id:string; permission:string; patterns?:string[] }
export interface Question { id:string; questions: { question:string; header?:string; multiple?:boolean; custom?:boolean; options:{label:string;description?:string}[] }[] }
export interface Detail { session:Session; messages:Message[]; nextCursor:string|null; status:{type:Status}; permissions:Permission[]; questions:Question[]; todos:unknown }
export const running=(status:Status)=>status==='busy'||status==='retry';
export const statusText=(status:Status)=>status==='busy'?'Běží':status==='retry'?'Opakuje se':'Neaktivní';

export function parseWorkspaceOrigin(raw:string, allowUsb:boolean) {
  const value=raw.trim();
  let url: URL;
  try { url=new URL(value); } catch { throw new Error('Zadej úplnou adresu Workspace API.'); }
  if(url.username||url.password||url.pathname!=='/'||value.includes('?')||value.includes('#'))
    throw new Error('Zadej pouze adresu serveru, bez cesty a přihlašovacích údajů.');
  if(url.protocol==='https:') return url.origin;
  if(allowUsb&&url.origin==='http://127.0.0.1:4321')return url.origin;
  throw new Error('Použij HTTPS nebo místní USB spojení na portu 4321.');
}
export function formSessionPayload(projectId:string,prompt:string) {
  if(!/^[A-Za-z0-9_-]{1,512}$/.test(projectId))throw new Error('Nejprve vyber projekt.');
  return {projectId,prompt:validatePrompt(prompt)};
}
export function validatePrompt(value:string) {
  const text=value.trim();
  if(!text||text.length>100000)throw new Error('Zadej neprázdný prompt do 100 000 znaků.');
  return text;
}
