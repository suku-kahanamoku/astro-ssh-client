import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import {createContext,useCallback,useContext,useEffect,useMemo,useState,type PropsWithChildren} from 'react';
import {createClient,type WorkspaceClient} from './client';
import {parseWorkspaceOrigin,type Credentials} from './contracts';

const STORAGE='workspace.connection.v1';
export const usbMode=Constants.expoConfig?.extra?.usb===true;
function validate(raw:Credentials):Credentials {
  const username=raw.username.trim();
  if(!username||username.length>64||username.includes(':')||!raw.password||raw.password.length>128)
    throw new Error('Vyplň uživatele a heslo.');
  return {origin:parseWorkspaceOrigin(raw.origin,usbMode),username,password:raw.password};
}

type Connection = {initializing:boolean; client:WorkspaceClient|null; credentials:Credentials|null; generation:number; save:(raw:Credentials)=>Promise<void>; disconnect:()=>Promise<void>};
const Context=createContext<Connection|null>(null);
export function ConnectionProvider({children}:PropsWithChildren) {
  const [initializing,setInitializing]=useState(true), [credentials,setCredentials]=useState<Credentials|null>(null);
  const [generation,setGeneration]=useState(0);
  useEffect(()=>{let mounted=true;
    void SecureStore.getItemAsync(STORAGE).then(value=>{if(value&&mounted)setCredentials(validate(JSON.parse(value)));}).catch(()=>{}).finally(()=>{if(mounted)setInitializing(false);});
    return ()=>{mounted=false;};
  },[]);
  const save=useCallback(async(raw:Credentials)=>{
    const next=validate(raw);
    const projects=await createClient(next).projects();
    if(!Array.isArray(projects)||projects.some(p=>!p||typeof p.id!=='string'||typeof p.relative!=='string'||typeof p.directory!=='string'))
      throw new Error('Zadaný server neposkytuje Workspace API.');
    await SecureStore.setItemAsync(STORAGE,JSON.stringify(next));
    setCredentials(next);
    setGeneration(n=>n+1);
  },[]);
  const disconnect=useCallback(async()=>{await SecureStore.deleteItemAsync(STORAGE);setCredentials(null);setGeneration(n=>n+1);},[]);
  const client=useMemo(()=>credentials?createClient(credentials):null,[credentials]);
  const value=useMemo(()=>({initializing,client,credentials,generation,save,disconnect}),[initializing,client,credentials,generation,save,disconnect]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useConnection(){const c=useContext(Context);if(!c)throw new Error('Connection context missing');return c;}
export function useClient(){const {client}=useConnection();if(!client)throw new Error('Workspace is disconnected');return client;}
