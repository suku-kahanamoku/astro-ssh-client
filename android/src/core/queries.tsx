import {focusManager,QueryClient,QueryClientProvider,useQuery,useQueryClient} from '@tanstack/react-query';
import {useEffect,useMemo,type PropsWithChildren} from 'react';
import {AppState} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import {useConnection,useClient} from './connection';

export const keys={projects:['projects'] as const,sessions:['sessions'] as const,details:['session'] as const,detail:(id:string,project:string)=>['session',id,project] as const,project:(id:string)=>['projects',id] as const};

function LiveInvalidation(){
  const {client}=useConnection(), queries=useQueryClient();
  useEffect(()=>{
    let controller:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined, refresh:ReturnType<typeof setTimeout>|undefined,attempt=0, current=true, dirty=false, reading=false;
    function stop(){controller?.abort();controller=undefined;if(timer)clearTimeout(timer);if(refresh)clearTimeout(refresh);timer=undefined;refresh=undefined;}
    function invalidate(){
      dirty=true;
      if(refresh||reading||!current||AppState.currentState!=='active')return;
      refresh=setTimeout(()=>{refresh=undefined;dirty=false;reading=true;
        void Promise.allSettled([
          queries.invalidateQueries({queryKey:keys.sessions},{cancelRefetch:false}),
          queries.invalidateQueries({queryKey:keys.details},{cancelRefetch:false}),
        ]).then(()=>{reading=false;if(dirty)invalidate();});
      },550);
    }
    function start(){
      if(!client||!current||controller||AppState.currentState!=='active')return;
      const c=new AbortController();controller=c;
      void client.events(c.signal,event=>{attempt=0;if(event.event==='change')invalidate();})
        .catch(()=>{}).finally(()=>{if(controller!==c)return;controller=undefined;if(!c.signal.aborted&&current){timer=setTimeout(start,Math.min(15000,900*2**attempt++));}});
    }
    const listener=AppState.addEventListener('change',state=>{focusManager.setFocused(state==='active');if(state==='active'){invalidate();start();}else stop();});
    if(AppState.currentState==='active')start();
    return ()=>{current=false;stop();listener.remove();};
  },[client,queries]);
  return null;
}
export function WorkspaceQueries({children}:PropsWithChildren){
  const {client}=useConnection();
  const queryClient=useMemo(()=>{
    // Each authenticated connection has its own in-memory query cache.
    void client;
    return new QueryClient({defaultOptions:{queries:{staleTime:4000,gcTime:300000,retry:1,refetchOnReconnect:true},mutations:{retry:false}}});
  },[client]);
  return <QueryClientProvider client={queryClient}><LiveInvalidation/>{children}</QueryClientProvider>;
}
export function useProjects(){const client=useClient(),focused=useIsFocused();return useQuery({queryKey:keys.projects,queryFn:({signal})=>client.projects(signal),enabled:focused,staleTime:30000});}
export function useProject(id:string){const client=useClient(),focused=useIsFocused();return useQuery({queryKey:keys.project(id),queryFn:({signal})=>client.project(id,signal),enabled:focused&&!!id,staleTime:30000});}
export function useSessions(){const client=useClient(),focused=useIsFocused();return useQuery({queryKey:keys.sessions,queryFn:({signal})=>client.sessions(signal),enabled:focused,refetchInterval:focused?15000:false});}
export function useDetail(id:string,project:string){const client=useClient(),focused=useIsFocused();return useQuery({queryKey:keys.detail(id,project),queryFn:({signal})=>client.detail(id,project,signal),enabled:focused&&!!id&&!!project,refetchInterval:q=>!focused?false:q.state.data?.status.type==='idle'?12000:2000});}
