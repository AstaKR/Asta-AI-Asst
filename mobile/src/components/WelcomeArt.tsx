import { Text, View } from "react-native";

import { Sticker, colors, fonts } from "./ui";

function Bubble({ name, caption, text, bg, ink, rotate }: { name: string; caption: string; text: string; bg: string; ink: string; rotate: string }) {
  return (
    <View style={{ transform: [{ rotate }] }}>
      <Sticker bg={bg} style={{ padding: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: ink, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: bg, fontFamily: fonts.displayBlack, fontSize: 15 }}>{name.slice(0, 1)}</Text>
          </View>
          <View>
            <Text style={{ color: ink, fontFamily: fonts.sansBold, fontSize: 14 }}>{name}</Text>
            <Text style={{ color: ink, opacity: 0.75, fontSize: 12 }}>{caption}</Text>
          </View>
        </View>
        <Text style={{ color: ink, fontSize: 19, lineHeight: 28, marginTop: 6, fontFamily: fonts.display }}>{text}</Text>
      </Sticker>
    </View>
  );
}

/** A made-up exchange for the sign-in screen: one person speaks Tamil, the other hears Hindi. */
export function WelcomeArt() {
  return (
    <View style={{ marginBottom: 18 }} accessible accessibilityLabel="Example: Priya says Hello, shall we meet tomorrow, in Tamil, and Arjun hears it in Hindi.">
      <View style={{ marginRight: 36 }}>
        <Bubble name="Priya" caption="speaks Tamil" text="வணக்கம்! நாளை சந்திப்போமா?" bg={colors.saffron} ink={colors.ink} rotate="-1.2deg" />
      </View>
      <View style={{ marginLeft: 36, marginTop: -4 }}>
        <Bubble name="Arjun" caption="hears Hindi" text="नमस्ते! क्या कल मिलें?" bg={colors.brand} ink="#fffaf0" rotate="1deg" />
      </View>
      <View style={{ position: "absolute", right: 4, top: -8, transform: [{ rotate: "8deg" }], backgroundColor: colors.chilli, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, paddingHorizontal: 10, paddingVertical: 4 }}>
        <Text style={{ color: "#fffaf0", fontFamily: fonts.sansBold, fontSize: 12 }}>live, not a recording</Text>
      </View>
    </View>
  );
}
