import {useLocalSearchParams} from 'expo-router';
import {ProjectScreen} from '../../../src/features/projects/ProjectScreen';
export default function Route(){const {id}=useLocalSearchParams<{id:string}>();return <ProjectScreen id={id??''}/>;}
