import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { LANGUAGE_NAMES, NATIVE_NAMES } from "../lib/languages";
import { colors, fonts, Icon } from "./ui";

export function LanguageKnob({ label, value, onChange }: { label: string; value: string; onChange: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{flex:1, alignItems:"center"}}>
      <Pressable accessibilityRole="button" accessibilityLabel={label + ", " + LANGUAGE_NAMES[value]}
        accessibilityState={{expanded:open}} onPress={() => setOpen(!open)}
        style={{minHeight:54,justifyContent:"center",alignItems:"center",gap:4}}>
        <Text style={{fontSize:13,color:colors.muted}}>{label}</Text>
        <View style={{flexDirection:"row",alignItems:"center",gap:5}}>
          <Text style={{fontSize:17,fontFamily:fonts.sansBold,color:colors.ink}}>{NATIVE_NAMES[value]}</Text>
          <Icon name={open ? "chevron-up" : "chevron-down"} size={15} color={colors.brand}/>
        </View>
      </Pressable>
      {open && Object.keys(LANGUAGE_NAMES).map(code => (
        <Pressable key={code} accessibilityRole="radio" accessibilityState={{checked:value === code}}
          onPress={() => { onChange(code); setOpen(false); }}
          style={{minHeight:44, alignItems:"center", justifyContent:"center", width:"100%"}}>
          <Text style={{color:value === code ? colors.brand : colors.ink, fontSize:16}}>{NATIVE_NAMES[code]}</Text>
        </Pressable>
      ))}
    </View>
  );
}
