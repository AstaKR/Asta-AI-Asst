import { router } from "expo-router";
import { ScrollView, View } from "react-native";

import { Card, ListItem, Muted, SectionHeader, Tile, colors } from "../../components/ui";

/** Translation tools hub. */
export default function ToolsScreen() {
  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.canvas }} contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
      <SectionHeader>Translation tools</SectionHeader>
      <View style={{ flexDirection: "row", gap: 12, marginBottom: 12 }}>
        <Tile icon="people" title="Face to face" subtitle="Share one phone and take turns speaking" onPress={() => router.push("/face")} />
        <Tile icon="flash" tone="accent" title="Instant" subtitle="Type or speak a phrase" onPress={() => router.push("/translate")} />
      </View>
      <View style={{ flexDirection: "row", gap: 12, marginBottom: 20 }}>
        <Tile icon="camera" tone="warn" title="Photo" subtitle="Signs, menus, letters, screenshots" onPress={() => router.push("/photo")} />
        <Tile icon="sparkles" tone="muted" title="Robot helper" subtitle="Tell it to call, translate or open" onPress={() => router.push("/assistant")} />
      </View>

      <SectionHeader>Phone calls</SectionHeader>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem icon="keypad" title="Dial" subtitle="Find a contact or dial a number" onPress={() => router.push("/dial")} />
        <ListItem icon="return-down-forward" tone="accent" title="Translate my phone calls" subtitle="Forward calls from your mobile number" onPress={() => router.push("/forwarding")} last />
      </Card>
      <SectionHeader>For your shop</SectionHeader>
      <Card style={{ paddingVertical: 4 }}>
        <ListItem icon="storefront-outline" title="Shop counter" subtitle="Tablets, staff PIN and minutes used" onPress={() => router.push("/business")} last />
      </Card>
      <Muted style={{ fontSize: 12, textAlign: "center", marginTop: 4 }}>Tamil · Hindi · English. AI translations can contain mistakes.</Muted>
    </ScrollView>
  );
}
