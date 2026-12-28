import {useState} from 'react';
import {View} from 'react-native';
import type {Detail,Permission,Question} from '../../core/contracts';
import type {WorkspaceClient} from '../../core/client';
import {Action,Copy,Field,Notice,Surface,styles} from '../../ui/components';

type Context={client:WorkspaceClient;id:string;project:string;refresh:()=>void};

function Approval({permission,client,id,project,refresh}:Context&{permission:Permission}){
  const [waiting,setWaiting]=useState(false),[error,setError]=useState<string>();
  async function send(reply:'once'|'always'|'reject'){setWaiting(true);setError(undefined);try{await client.permission(id,project,permission.id,reply);refresh();}catch(e){setError((e as Error).message);}finally{setWaiting(false);}}
  return <Surface style={{gap:8}}><Copy style={{fontWeight:'800'}}>Codex žádá o oprávnění</Copy><Copy>{permission.permission}</Copy>
    {permission.patterns && <Copy muted selectable>{Array.isArray(permission.patterns)?permission.patterns.join("\n"):JSON.stringify(permission.patterns,null,2)}</Copy>}
    {error&&<Notice error>{error}</Notice>}
    <View style={styles.row}><Action label="Povolit jednou" disabled={waiting} onPress={()=>void send('once')}/>{permission.canRemember!==false && <Action label="Povolit vždy v relaci" secondary disabled={waiting} onPress={()=>void send('always')}/>}<Action label="Zamítnout" secondary disabled={waiting} onPress={()=>void send('reject')}/></View>
  </Surface>;
}

function QuestionForm({question,client,id,project,refresh}:Context&{question:Question}){
  const [selected,setSelected]=useState<Record<number,string[]>>({}),[custom,setCustom]=useState<Record<number,string>>({}),[waiting,setWaiting]=useState(false),[error,setError]=useState<string>();
  const answers=question.questions.map((q,i)=>{const value=custom[i]?.trim();const choices=selected[i]??[];return value?q.multiple?[...choices,value]:[value]:choices;});
  async function send(value:string[][]|null){setWaiting(true);setError(undefined);try{await client.question(id,project,question.id,value);refresh();}catch(e){setError((e as Error).message);}finally{setWaiting(false);}}
  return <Surface style={{gap:8}}><Copy style={{fontWeight:'800'}}>Codex čeká na odpověď</Copy>
    {question.questions.map((q,i)=><View key={i} style={{gap:6}}><Copy style={{fontWeight:'700'}}>{q.question||q.header}</Copy>{q.options?.map(option=>{
      const active=(selected[i]??[]).includes(option.label);
      return <Action key={option.label} label={option.label+(option.description?' – '+option.description:'')} secondary={!active} accessibilityState={{selected:active}} onPress={()=>setSelected(old=>{const before=old[i]??[];return {...old,[i]:q.multiple?(active?before.filter(s=>s!==option.label):[...before,option.label]):[option.label]};})}/>;
    })}{q.custom!==false&&<Field label="Vlastní odpověď" maxLength={4000} value={custom[i]??''} onChangeText={v=>setCustom(old=>({...old,[i]:v}))}/>}</View>)}
    {error&&<Notice error>{error}</Notice>}
    <View style={styles.row}><Action label="Odeslat odpověď" disabled={waiting||answers.some(a=>a.length===0)} onPress={()=>void send(answers)}/><Action label="Odmítnout" secondary disabled={waiting} onPress={()=>void send(null)}/></View>
  </Surface>;
}

export function SessionActions({detail,...context}:Context&{detail:Detail}){
  const [showTodos,setShowTodos]=useState(false);
  return <View style={{gap:8}}>
    {detail.permissions.map(p=><Approval key={p.id} permission={p} {...context}/>)}
    {detail.questions.map(q=><QuestionForm key={q.id} question={q} {...context}/>)}
    {Array.isArray(detail.todos)&&detail.todos.length>0&&<Surface style={{gap:6}}><Action label="Plán a úkoly" secondary accessibilityState={{expanded:showTodos}} onPress={()=>setShowTodos(!showTodos)}/>{showTodos&&detail.todos.map((todo,i)=><Copy key={i} selectable>{typeof todo?.content==='string'?`${todo.status??''} · ${todo.content}`:JSON.stringify(todo)}</Copy>)}</Surface>}
  </View>;
}
