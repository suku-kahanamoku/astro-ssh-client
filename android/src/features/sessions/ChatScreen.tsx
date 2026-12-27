import {useMutation,useQueryClient} from '@tanstack/react-query';
import {useEffect,useMemo,useRef,useState} from 'react';
import {FlatList,KeyboardAvoidingView,View} from 'react-native';
import {useClient} from '../../core/connection';
import {running,validatePrompt,type Message} from '../../core/contracts';
import {keys,useDetail} from '../../core/queries';
import {Action,Field,Heading,Notice,Page,StatePanel,StatusBadge,Surface,styles} from '../../ui/components';
import {MessageCard} from './MessageCard';
import {SessionActions} from './SessionActions';

export function ChatScreen({id,project,submitted}:{id:string;project:string;submitted?:string}){
  const client=useClient(), cache=useQueryClient(), detail=useDetail(id,project);
  const [prompt,setPrompt]=useState(''),[queued,setQueued]=useState(submitted==='yes');
  const [older,setOlder]=useState<Message[]>([]),[cursor,setCursor]=useState<string|null|undefined>(undefined);
  const list=useRef<FlatList<Message>>(null),bottom=useRef(true);
  const messages=useMemo(()=>{
    const rows=new Map(older.map(message=>[message.info.id,message]));
    for(const message of detail.data?.messages??[])rows.set(message.info.id,message);
    return [...rows.values()];
  },[older,detail.data?.messages]);
  const count=messages.length;
  useEffect(()=>{if(queued){const timer=setTimeout(()=>setQueued(false),5000);return ()=>clearTimeout(timer);}},[queued]);
  const refresh=()=>{void cache.invalidateQueries({queryKey:keys.detail(id,project)});void cache.invalidateQueries({queryKey:keys.sessions});};
  const send=useMutation({mutationFn:()=>client.prompt(id,project,validatePrompt(prompt)),onSuccess:()=>{setPrompt('');setQueued(true);bottom.current=true;refresh();}});
  const abort=useMutation({mutationFn:()=>client.abort(id,project),onSuccess:()=>{setQueued(false);refresh();}});
  const next=cursor===undefined?detail.data?.nextCursor:cursor;
  const previous=useMutation({mutationFn:()=>client.detail(id,project,undefined,next??undefined),onSuccess:page=>{bottom.current=false;setOlder(old=>[...page.messages,...old]);setCursor(page.nextCursor);}});
  const status=detail.data?.status.type??'idle';
  return <Page><KeyboardAvoidingView style={styles.page} behavior="height">
    <FlatList ref={list} data={messages} keyExtractor={item=>item.info.id} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" maintainVisibleContentPosition={{minIndexForVisible:0}}
      renderItem={({item})=><MessageCard message={item}/>} ItemSeparatorComponent={()=> <View style={styles.listGap}/>}
      onScroll={({nativeEvent})=>{bottom.current=nativeEvent.contentSize.height-nativeEvent.contentOffset.y-nativeEvent.layoutMeasurement.height<110;}} scrollEventThrottle={200}
      onContentSizeChange={()=>{if(bottom.current&&count)list.current?.scrollToEnd({animated:false});}}
      ListHeaderComponent={<View style={{marginBottom:12}}><Heading title={detail.data?.session.title??'Detail relace'} eyebrow="OpenCode" subtitle={detail.data?.session.directory}/>
        {!!detail.data&&<StatusBadge value={status}/>}<StatePanel loading={detail.isPending} error={detail.error} retry={()=>void detail.refetch()}/>
        {!detail.isPending&&!detail.error&&!count&&<Notice>Relace zatím neobsahuje žádné zprávy.</Notice>}
        {submitted==='unconfirmed'&&<Notice error>Doručení prvního promptu nebylo potvrzené. Zkontroluj historii před opakováním.</Notice>}
        {next&&<Action label="Načíst starší zprávy" secondary busy={previous.isPending} onPress={()=>previous.mutate()}/>}
        {previous.error&&<Notice error>{previous.error.message}</Notice>}
      </View>}
      ListFooterComponent={detail.data?<SessionActions detail={detail.data} client={client} project={project} id={id} refresh={refresh}/>:null}/>
    <Surface style={{borderRadius:0,gap:8}}><Field label="Prompt" value={prompt} onChangeText={setPrompt} multiline maxLength={100000} placeholder="Napiš další zprávu…" style={{minHeight:56,maxHeight:135,textAlignVertical:'top'}}/>
      {(send.error||abort.error)&&<Notice error>{(send.error??abort.error)?.message}</Notice>}
      {queued&&!running(status)&&<Notice>Čekám na spuštění…</Notice>}
      <View style={styles.row}><Action label="Odeslat" disabled={!detail.data||!prompt.trim()||running(status)||queued} busy={send.isPending} onPress={()=>send.mutate()}/>{running(status)&&<Action label="Zastavit" secondary busy={abort.isPending} onPress={()=>abort.mutate()}/>}</View>
    </Surface>
  </KeyboardAvoidingView></Page>;
}
