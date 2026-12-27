import {useColorScheme} from 'react-native';

const light={bg:'#f1f0ea',surface:'#fffefa',ink:'#24352c',muted:'#536157',border:'#dedfd4',primary:'#244c39',onPrimary:'#ffffff',accent:'#d4ddbc',danger:'#9d352b',info:'#dbeaf5',onInfo:'#163d60'};
const dark={bg:'#18221c',surface:'#223027',ink:'#e6eee6',muted:'#bcc9b7',border:'#405247',primary:'#b7d9aa',onPrimary:'#18221c',accent:'#3e5240',danger:'#ffb3a8',info:'#253f52',onInfo:'#c0dff5'};
export function useTheme(){const isDark=useColorScheme()==='dark';return {isDark, colors:isDark?dark:light};}
export const spacing={xs:4,sm:8,md:12,lg:16,xl:24};
