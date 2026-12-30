import {ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type PressableProps,type TextInputProps,type TextProps,type ViewProps} from 'react-native';
import type {PropsWithChildren, Ref} from 'react';
import {running,statusText,type Status} from '../core/contracts';
import {useTheme,spacing} from './theme';

export function Page({style,...props}:ViewProps){const {colors}=useTheme();return <View {...props} style={[styles.page,{backgroundColor:colors.bg},style]}/>;}
export function Surface({style,...props}:ViewProps){const {colors}=useTheme();return <View {...props} style={[styles.surface,{backgroundColor:colors.surface,borderColor:colors.border},style]}/>;}
export function Copy({style,muted=false,...props}:TextProps&{muted?:boolean}){const {colors}=useTheme();return <Text {...props} style={[styles.copy,{color:muted?colors.muted:colors.ink},style]}/>;}
export function Heading({title,subtitle,eyebrow}: {title:string;subtitle?:string;eyebrow?:string}){
  const {colors}=useTheme();return <View style={styles.heading}>{eyebrow&&<Copy style={{color:colors.primary,fontWeight:'800',fontSize:12,letterSpacing:1.1,textTransform:'uppercase'}}>{eyebrow}</Copy>}<Copy accessibilityRole="header" style={styles.title}>{title}</Copy>{subtitle&&<Copy muted>{subtitle}</Copy>}</View>;
}
export function Action({label,secondary=false,busy=false,disabled,style,...props}:Omit<PressableProps,'children'|'style'>&{label:string;secondary?:boolean;busy?:boolean;style?:any}){
  const {colors}=useTheme();const unavailable=disabled||busy;return <Pressable {...props} accessibilityRole="button" accessibilityState={{disabled:unavailable,busy}} disabled={unavailable} style={({pressed})=>[styles.action,{backgroundColor:secondary?colors.surface:colors.primary,borderColor:secondary?colors.border:colors.primary,opacity:unavailable?.54:pressed?.72:1},style]}>{busy&&<ActivityIndicator size="small" color={secondary?colors.ink:colors.onPrimary}/>}<Text style={{color:secondary?colors.ink:colors.onPrimary,fontSize:15,fontWeight:'700'}}>{label}</Text></Pressable>;
}
export function Field({label,style,...props}:TextInputProps&{label:string;ref?:Ref<TextInput>}){
  const {colors}=useTheme();return <View style={{gap:spacing.xs}}><Copy style={styles.label}>{label}</Copy><TextInput {...props} accessibilityLabel={label} placeholderTextColor={colors.muted} style={[styles.input,{color:colors.ink,borderColor:colors.border,backgroundColor:colors.surface},style]}/></View>;
}
export function Notice({error=false,children}:PropsWithChildren<{error?:boolean}>){const {colors}=useTheme();return <Copy accessibilityRole={error?'alert':undefined} muted={!error} style={error?{color:colors.danger}:undefined}>{children}</Copy>;}
export function StatePanel({loading,error,empty,retry}: {loading?:boolean;error?:Error|null;empty?:string;retry?:()=>void}){
  const {colors}=useTheme();if(!loading&&!error&&!empty)return null;
  return <Surface style={{gap:spacing.md,marginVertical:spacing.sm}}>{loading&&<><ActivityIndicator color={colors.primary}/><Copy muted>Načítám…</Copy></>}{error&&<><Notice error>{error.message}</Notice>{retry&&<Action label="Zkusit znovu" secondary onPress={retry}/>}</>}{empty&&!loading&&!error&&<Copy muted>{empty}</Copy>}</Surface>;
}
export function StatusBadge({value}:{value:Status}){
  const {colors}=useTheme();const active=running(value);return <View accessibilityLabel={statusText(value)} style={[styles.status,{backgroundColor:active?colors.info:colors.bg}]}>{active&&<ActivityIndicator size="small" color={colors.onInfo}/>}<Text style={{fontSize:13,fontWeight:'700',color:active?colors.onInfo:colors.muted}}>{statusText(value)}</Text></View>;
}
export const styles=StyleSheet.create({
  page:{flex:1}, content:{padding:spacing.lg,gap:spacing.md,flexGrow:1}, surface:{padding:spacing.md,borderWidth:1,borderRadius:14},
  copy:{fontSize:16,lineHeight:22}, heading:{gap:spacing.xs,paddingTop:spacing.sm,marginBottom:spacing.md}, title:{fontSize:30,lineHeight:35,fontWeight:'800',letterSpacing:-.7},
  label:{fontWeight:'700'}, input:{padding:spacing.md,borderWidth:1,borderRadius:10,minHeight:48,fontSize:16},
  action:{minHeight:46,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:spacing.sm,paddingHorizontal:spacing.md,paddingVertical:spacing.sm,borderWidth:1,borderRadius:10},
  status:{borderRadius:20,paddingVertical:spacing.xs,paddingHorizontal:spacing.sm,flexDirection:'row',gap:spacing.xs,alignItems:'center',alignSelf:'flex-start'},
  row:{flexDirection:'row',gap:spacing.sm,alignItems:'center',flexWrap:'wrap'}, listGap:{height:spacing.sm},
});
