import { Linking, Pressable, Text, View } from "react-native";

import { getApiUrl } from "../config";
import { colors } from "./ui";

const LINKS = [["privacy", "Privacy"], ["terms", "Terms"], ["refund", "Refunds"], ["contact", "Contact"]] as const;

/** The policy pages live on the website of the server in use. */
export function LegalLinks() {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 18 }}>
      {LINKS.map(([path, label]) => (
        <Pressable key={path} accessibilityRole="link" onPress={() => void Linking.openURL(`${getApiUrl()}/${path}`).catch(() => undefined)} style={{ minHeight: 44, justifyContent: "center" }}>
          <Text style={{ color: colors.brand, fontSize: 13, fontWeight: "600" }}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
