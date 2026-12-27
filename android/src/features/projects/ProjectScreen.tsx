import {lazy,Suspense} from 'react';
import {KeyboardAvoidingView,View} from 'react-native';
import {useProject} from '../../core/queries';
import {Heading,Page,StatePanel,styles} from '../../ui/components';

const TerminalPanel=lazy(()=>import('../terminal/TerminalPanel').then(module=>({default:module.TerminalPanel})));

export function ProjectScreen({id}:{id:string}){
  const project=useProject(id);
  return <Page><KeyboardAvoidingView style={styles.page} behavior="height"><View style={styles.content}>
    <Heading eyebrow="Projektový terminál" title={project.data?.name??'Projekt'} subtitle={project.data?.directory}/>
    <StatePanel loading={!!id&&project.isPending} error={project.error} retry={()=>void project.refetch()} empty={!id?'Projekt nebyl vybrán.':undefined}/>
    {project.data&&<Suspense fallback={<StatePanel loading/>}><TerminalPanel key={project.data.id} project={project.data.id}/></Suspense>}
  </View></KeyboardAvoidingView></Page>;
}
