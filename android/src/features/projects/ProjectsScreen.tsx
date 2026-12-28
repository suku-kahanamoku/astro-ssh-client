import {useProjectSearch} from './useProjectSearch';
import {router} from 'expo-router';
import {FlatList,Pressable,View} from 'react-native';
import {useProjects} from '../../core/queries';
import {Copy,Heading,Page,StatePanel,Surface,styles} from '../../ui/components';
export function ProjectsScreen(){const projects=useProjects(), search=useProjectSearch(projects.data);return <Page><FlatList data={search.results} keyboardShouldPersistTaps="handled" keyExtractor={p=>p.id} contentContainerStyle={styles.content} refreshing={projects.isRefetching} onRefresh={()=>void projects.refetch()} ItemSeparatorComponent={()=> <View style={styles.listGap}/>}
  ListHeaderComponent={<View style={{gap:10,marginBottom:14}}><Heading title="Projekty" eyebrow="Contabo Workspace" subtitle="Git projekty a jejich interaktivní terminály."/>{search.field}</View>}
  ListEmptyComponent={<StatePanel loading={projects.isPending} error={projects.error} empty="Nebyly nalezeny projekty." retry={()=>void projects.refetch()}/>}
  renderItem={({item})=><Pressable accessibilityRole="link" style={({pressed})=>({opacity:pressed?.7:1})} onPress={()=>router.push({pathname:'/projects/[id]',params:{id:item.id}})}><Surface style={{gap:4}}><Copy style={{fontWeight:'800'}}>{item.relative}</Copy><Copy muted style={{fontSize:13}} numberOfLines={2}>{item.directory}</Copy></Surface></Pressable>}/></Page>;}
