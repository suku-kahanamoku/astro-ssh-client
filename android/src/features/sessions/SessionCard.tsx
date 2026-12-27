import {memo} from 'react';
import {router} from 'expo-router';
import {ActivityIndicator,Pressable,View} from 'react-native';
import {running,type SessionRow} from '../../core/contracts';
import {Copy,StatusBadge,Surface,styles} from '../../ui/components';
import {useTheme} from '../../ui/theme';

const when=new Intl.DateTimeFormat('cs-CZ',{dateStyle:'short',timeStyle:'short'});
export const SessionCard=memo(function SessionCard({session}: {session:SessionRow}){
  const {colors}=useTheme();
  return <Pressable accessibilityRole="link" accessibilityLabel={session.title||'Relace bez názvu'} onPress={()=>router.push({pathname:'/ai/[id]',params:{id:session.id,project:session.projectId}})} style={({pressed})=>({opacity:pressed?.7:1})}>
    <Surface style={{gap:7}}><View style={[styles.row,{flexWrap:'nowrap'}]}>{running(session.status)&&<ActivityIndicator size="small" color={colors.primary} accessible={false}/>}<Copy numberOfLines={2} style={{flex:1,fontWeight:'800'}}>{session.title||'Relace bez názvu'}</Copy></View>
      <Copy muted numberOfLines={1}>{session.projectName}</Copy><View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}><StatusBadge value={session.status}/>{session.time?.updated&&<Copy muted style={{fontSize:13}}>{when.format(session.time.updated)}</Copy>}</View>
    </Surface>
  </Pressable>;
});
