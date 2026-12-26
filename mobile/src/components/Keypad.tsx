import { Pressable, Text, Vibration, View } from "react-native";

import { KEY_LETTERS } from "../lib/smartDial";
import { Icon, colors, fonts } from "./ui";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "+", "0"] as const;

/** A phone keypad. Keys give a tiny buzz; hold the delete key to clear everything. */
export function Keypad({ onKey, onBackspace, onClear }: { onKey: (k: string) => void; onBackspace: () => void; onClear: () => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 9, width:"100%", maxWidth:306, alignSelf:"center" }} accessibilityLabel="Keypad">
      {KEYS.map((k) => (
        <Pressable
          key={k}
          accessibilityRole="button"
          accessibilityLabel={KEY_LETTERS[k] ? `${k} ${KEY_LETTERS[k].split("").join(" ")}` : k}
          onPress={() => {
            Vibration.vibrate(8);
            onKey(k);
          }}
          style={{ width: "31.5%", alignItems:"center" }}
        >
          {({ pressed }) => (
            <View style={{ height: 58, width:58, borderRadius:29, backgroundColor:pressed ? colors.brandSoft : colors.surface, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontSize: 26, fontFamily: fonts.display, color: colors.ink, lineHeight: 28 }}>{k}</Text>
              <Text style={{ fontSize: 9, letterSpacing: 2, fontFamily: fonts.sansBold, color: colors.muted, height: 11 }}>{KEY_LETTERS[k]}</Text>
            </View>
          )}
        </Pressable>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Delete the last character (hold to clear)"
        onPress={() => {
          Vibration.vibrate(8);
          onBackspace();
        }}
        onLongPress={() => {
          Vibration.vibrate(20);
          onClear();
        }}
        delayLongPress={600}
        style={{ width: "31.5%", alignItems:"center" }}
      >
        {({ pressed }) => (
          <View style={{ height: 58, width:58, borderRadius:29, backgroundColor:pressed ? colors.brandSoft : colors.surface, alignItems: "center", justifyContent: "center" }}>
            <Icon name="backspace-outline" size={26} />
          </View>
        )}
      </Pressable>
    </View>
  );
}
