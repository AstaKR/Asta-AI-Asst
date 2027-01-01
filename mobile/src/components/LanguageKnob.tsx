import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { LANGUAGE_NAMES, NATIVE_NAMES, VOICE_LANGUAGES } from "../lib/languages";
import { LanguageSheet } from "./LanguageSheet";
import { colors, fonts, Icon } from "./ui";

const OPTIONS = VOICE_LANGUAGES.map((l) => ({ ...l, code: `${l.code}-IN` }));

export function LanguageKnob({ label, value, onChange }: { label: string; value: string; onChange: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{flex:1, alignItems:"center"}}>
      <Pressable accessibilityRole="button" accessibilityLabel={label + ", " + LANGUAGE_NAMES[value]}
        accessibilityState={{expanded:open}} onPress={() => setOpen(true)}
        style={{minHeight:54,justifyContent:"center",alignItems:"center",gap:4}}>
        <Text style={{fontSize:13,color:colors.muted}}>{label}</Text>
        <View style={{flexDirection:"row",alignItems:"center",gap:5}}>
          <Text style={{fontSize:17,fontFamily:fonts.sansBold,color:colors.ink}}>{NATIVE_NAMES[value]}</Text>
          <Icon name="chevron-down" size={15} color={colors.brand}/>
        </View>
      </Pressable>
      <LanguageSheet open={open} title={label} options={OPTIONS} value={value} onPick={onChange} onClose={() => setOpen(false)} />
    </View>
  );
}
