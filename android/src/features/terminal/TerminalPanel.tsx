import {useCallback,useRef,useState} from 'react';
import {useFocusEffect} from 'expo-router';
import {View} from 'react-native';
import WebView,{type WebViewMessageEvent} from 'react-native-webview';
import {Action,Copy,Field,Notice,Surface,styles} from '../../ui/components';
import html from './terminal-html.generated';
import {encodeTerminalFrame,isTerminalSource,parseTerminalEvent,terminalDocument,type TerminalFrame} from './protocol';
import {useTerminal} from './useTerminal';

const source={html,baseUrl:terminalDocument};
export function TerminalPanel({project}:{project:string}){
  const view=useRef<WebView>(null), [rendererReady,setRendererReady]=useState(false), [command,setCommand]=useState('');
  const [focused,setFocused]=useState(false),[renderer,setRenderer]=useState(0);
  useFocusEffect(useCallback(()=>{setFocused(true);return()=>setFocused(false);},[]));
  const render=useCallback((message:TerminalFrame)=>view.current?.injectJavaScript(`window.receiveWorkspaceTerminal(${encodeTerminalFrame(message)});true;`),[]);
  const terminal=useTerminal(project,focused&&rendererReady,render);
  const connected=terminal.phase==='connected';
  const receive=(event:WebViewMessageEvent)=>{
    if(!isTerminalSource(event.nativeEvent.url))return;
    const decoded=parseTerminalEvent(event.nativeEvent.data);
    if(decoded?.type==='ready')setRendererReady(true);
    if(decoded?.type==='input')terminal.input(decoded.data);
    if(decoded?.type==='resize')terminal.resize(decoded.rows,decoded.cols);
  };
  function submit(){if(!connected||!command)return;terminal.input(command+'\r');setCommand('');}
  return <Surface style={{flex:1, gap:8}}>
    <Copy style={{fontWeight:'800'}}>{({idle:'Terminál není otevřený',connecting:'Připojuji terminál…',connected:'Terminál připojený',disconnected:'Terminál odpojený'})[terminal.phase]}</Copy>
    {terminal.error&&<Notice error>{terminal.error}</Notice>}
    <View style={styles.row}><Action label="Připojit" busy={terminal.phase==='connecting'} disabled={!rendererReady||connected} onPress={()=>void terminal.open()}/>
      <Action label="Ctrl+C" secondary disabled={!connected} onPress={()=>terminal.input('\u0003')}/>
      <Action label="Ukončit shell" secondary disabled={!terminal.canClose} onPress={()=>void terminal.close()}/>
    </View>
    <View style={{flex:1,minHeight:115,overflow:'hidden',borderRadius:9,backgroundColor:'#152017'}}>
      <WebView key={renderer} ref={view} source={source} onMessage={receive} originWhitelist={['*']} onShouldStartLoadWithRequest={r=>isTerminalSource(r.url)}
        onRenderProcessGone={()=>{setRendererReady(false);setRenderer(n=>n+1);}}
        javaScriptEnabled domStorageEnabled={false} allowFileAccess={false} allowUniversalAccessFromFileURLs={false} setSupportMultipleWindows={false} mixedContentMode="never" style={{backgroundColor:'#152017'}}/>
    </View>
    <Field label="Příkaz" placeholder="git status" value={command} onChangeText={setCommand} maxLength={8192} editable={connected} autoCorrect={false} autoCapitalize="none" returnKeyType="send" onSubmitEditing={submit}/>
    <Action label="Spustit příkaz" secondary disabled={!connected||!command} onPress={submit}/>
  </Surface>;
}
