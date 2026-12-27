import {useMemo} from 'react';
import {SectionList,View} from 'react-native';
import {useProjects,useSessions} from '../../core/queries';
import {running,type SessionRow} from '../../core/contracts';
import {Copy,Heading,Page,StatePanel,Surface,styles} from '../../ui/components';
import {SessionCard} from '../sessions/SessionCard';

type Row={key:string;session?:SessionRow};
export function DashboardScreen(){
  const sessions=useSessions(),projects=useProjects();
  const sections=useMemo(()=>{
    const all=sessions.data??[], active=all.filter(s=>running(s.status)), finished=all.filter(s=>!running(s.status));
    const row=(data:SessionRow[],key:string):Row[]=>data.length?data.map(session=>({key:session.id,session})):[{key}];
    return [{title:'Běžící relace',count:active.length,data:row(active,'empty-active')},{title:'Dokončené a neaktivní',count:finished.length,data:row(finished,'empty-finished')}];
  },[sessions.data]);
  return <Page><SectionList sections={sessions.data?sections:[]} keyExtractor={item=>item.key} contentContainerStyle={styles.content} stickySectionHeadersEnabled={false}
    onRefresh={()=>{void sessions.refetch();void projects.refetch();}} refreshing={sessions.isRefetching&&sessions.fetchStatus==='fetching'}
    ListHeaderComponent={<><Heading title="Dashboard" eyebrow="Contabo Workspace" subtitle="Přehled OpenCode a práce na serveru."/>
      <View style={[styles.row,{marginBottom:12}]}>{[ ['Běží',sessions.data?sections[0]?.count:undefined],['Neaktivní',sessions.data?sections[1]?.count:undefined],['Projekty',projects.data?.length] ].map(([label,value])=><Surface key={label} style={{flex:1,minWidth:88}}><Copy muted style={{fontSize:13}}>{label}</Copy><Copy style={{fontSize:25,fontWeight:'800',lineHeight:31}}>{value??'–'}</Copy></Surface>)}</View>
      <StatePanel loading={sessions.isPending} error={sessions.error} retry={()=>void sessions.refetch()}/></>}
    renderSectionHeader={({section})=><Copy accessibilityRole="header" style={{fontWeight:'800',fontSize:19,marginVertical:8}}>{section.title} · {section.count}</Copy>}
    renderItem={({item})=><View style={{marginBottom:8}}>{item.session?<SessionCard session={item.session}/>:<StatePanel empty="V této části zatím nejsou žádné relace."/>}</View>}/></Page>;
}
