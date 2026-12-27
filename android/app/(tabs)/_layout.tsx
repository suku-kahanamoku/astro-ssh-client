import {router,Tabs} from 'expo-router';
import {Text} from 'react-native';
import {Action} from '../../src/ui/components';
import {useTheme} from '../../src/ui/theme';

export default function Layout(){
  const {colors}=useTheme();
  function icon(symbol:string){return ({color,size}:{color:string;size:number})=><Text accessibilityElementsHidden style={{color,fontSize:size}}>{symbol}</Text>;}
  return <Tabs screenOptions={{tabBarActiveTintColor:colors.primary,tabBarInactiveTintColor:colors.muted,tabBarStyle:{backgroundColor:colors.surface,borderColor:colors.border},headerStyle:{backgroundColor:colors.surface},headerTintColor:colors.ink,headerRight:()=> <Action label="Připojení" secondary style={{marginRight:12,minHeight:40}} onPress={()=>router.push('/connection')}/>}}>
    <Tabs.Screen name="index" options={{title:'Dashboard',tabBarIcon:icon('▤')}}/>
    <Tabs.Screen name="ai" options={{title:'AI relace',headerShown:false,tabBarIcon:icon('◈')}}/>
    <Tabs.Screen name="projects" options={{title:'Projekty',headerShown:false,tabBarIcon:icon('▱')}}/>
  </Tabs>;
}
