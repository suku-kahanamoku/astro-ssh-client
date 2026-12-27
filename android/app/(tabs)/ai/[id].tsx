import {useLocalSearchParams} from 'expo-router';
import {ChatScreen} from '../../../src/features/sessions/ChatScreen';
import {Page,StatePanel,styles} from '../../../src/ui/components';
export default function Route(){const {id,project,submitted}=useLocalSearchParams<{id:string;project?:string;submitted?:string}>();return id&&project?<ChatScreen id={id} project={project} submitted={submitted}/>:<Page style={styles.content}><StatePanel empty="Relace nemá vybraný projekt."/></Page>;}
