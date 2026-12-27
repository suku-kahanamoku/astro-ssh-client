import {router} from 'expo-router';
import {FlatList,View} from 'react-native';
import {useSessions} from '../../core/queries';
import {Action,Heading,Page,StatePanel,styles} from '../../ui/components';
import {SessionCard} from './SessionCard';
export function SessionsScreen(){const data=useSessions();return <Page><FlatList data={data.data??[]} keyExtractor={row=>row.id} contentContainerStyle={styles.content} renderItem={({item})=><SessionCard session={item}/>} ItemSeparatorComponent={()=> <View style={styles.listGap}/>}
  ListHeaderComponent={<View style={{marginBottom:12}}><Heading title="AI relace" eyebrow="OpenCode" subtitle="Otevři existující chat nebo vytvoř novou relaci ve vybraném projektu."/><Action label="Nová relace" onPress={()=>router.push('/ai/new')}/></View>}
  ListEmptyComponent={<StatePanel loading={data.isPending} error={data.error} empty="Žádné AI relace." retry={()=>void data.refetch()}/>} refreshing={data.isRefetching} onRefresh={()=>void data.refetch()}/></Page>;}
