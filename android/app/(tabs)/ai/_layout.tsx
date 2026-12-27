import {Stack} from 'expo-router';
import {useTheme} from '../../../src/ui/theme';
export default function Layout(){const {colors}=useTheme();return <Stack screenOptions={{headerStyle:{backgroundColor:colors.surface},headerTintColor:colors.ink}}><Stack.Screen name="index" options={{title:'AI relace'}}/><Stack.Screen name="[id]" options={{title:'Detail relace'}}/><Stack.Screen name="new" options={{title:'Nová relace'}}/></Stack>;}
