import {Stack} from 'expo-router';
import {StatusBar} from 'expo-status-bar';
import {ActivityIndicator} from 'react-native';
import {ConnectionProvider,useConnection} from '../src/core/connection';
import {WorkspaceQueries} from '../src/core/queries';
import {Page} from '../src/ui/components';
import {useTheme} from '../src/ui/theme';

function Routes(){
  const {initializing,client,generation}=useConnection(),{colors,isDark}=useTheme();
  if(initializing)return <Page style={{justifyContent:'center'}}><ActivityIndicator color={colors.primary}/></Page>;
  return <WorkspaceQueries key={generation}><StatusBar style={isDark?'light':'dark'}/><Stack screenOptions={{headerStyle:{backgroundColor:colors.surface},headerTintColor:colors.ink,contentStyle:{backgroundColor:colors.bg}}}>
    <Stack.Protected guard={Boolean(client)}><Stack.Screen name="(tabs)" options={{headerShown:false}}/></Stack.Protected>
    <Stack.Screen name="connection" options={{title:'Připojení'}}/>
  </Stack></WorkspaceQueries>;
}
export default function Root(){return <ConnectionProvider><Routes/></ConnectionProvider>;}
