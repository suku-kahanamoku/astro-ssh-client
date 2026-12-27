import {router} from 'expo-router';
import {useState} from 'react';
import {KeyboardAvoidingView,ScrollView,View} from 'react-native';
import {usbMode,useConnection} from '../../core/connection';
import {Action,Field,Heading,Notice,Page,Surface,styles} from '../../ui/components';

export function ConnectionScreen(){
  const {credentials,save,disconnect}=useConnection();
  const [origin,setOrigin]=useState(credentials?.origin??(usbMode?'http://127.0.0.1:4321':''));
  const [username,setUsername]=useState(credentials?.username??''),[password,setPassword]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState<string>();
  async function connect(){if(busy)return;setBusy(true);setError(undefined);try{await save({origin,username,password});router.dismissTo('/');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  async function leave(){setBusy(true);try{await disconnect();setPassword('');}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
  return <Page><KeyboardAvoidingView style={styles.page} behavior="height"><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
    <Heading title="Contabo Workspace" eyebrow="Mobilní konzole" subtitle="Připoj se k Workspace API pro své AI relace a projekty."/>
    <Surface style={{gap:14}}>
      <Field label="Adresa Workspace API" value={origin} onChangeText={value=>{setOrigin(value);if(value!==origin)setPassword('');}} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://workspace.example.cz"/>
      <Field label="Uživatel" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} autoComplete="username"/>
      <Field label="Heslo" value={password} onChangeText={setPassword} autoCapitalize="none" secureTextEntry autoComplete="current-password" onSubmitEditing={()=>void connect()}/>
      {usbMode&&<Notice>Pro místní připojení použij USB přesměrování portu 4321.</Notice>}
      {error&&<Notice error>{error}</Notice>}
      <Action label="Připojit" busy={busy} disabled={!origin||!username||!password} onPress={()=>void connect()}/>
      {credentials&&<View><Action label="Odpojit" secondary disabled={busy} onPress={()=>void leave()}/></View>}
    </Surface>
  </ScrollView></KeyboardAvoidingView></Page>;
}
