import { router } from "expo-router";
import { useEffect, useState } from "react";
import { AccessibilityInfo, ScrollView, Text, View } from "react-native";

import { Button, Card, Icon, IconBadge, Muted, Screen, Sticker, colors, fonts, type IconName } from "../components/ui";
import { STAGES } from "../lib/pipeline";

const STAGE_ICONS: IconName[] = ["mic-outline", "create-outline", "language-outline", "volume-high-outline"];
const STAGE_TINTS = ["#e1e8ff", "#cdf3ea", "#ede4ff", "#ffe4d3"];
const SAMPLES = [
  { say: "வணக்கம், எப்படி இருக்கீங்க?", heard: "नमस्ते, आप कैसे हैं?", route: "தமிழ் → हिन्दी" },
  { say: "मुझे कल सुबह मिलना है।", heard: "நாளை காலை நான் சந்திக்க வேண்டும்.", route: "हिन्दी → தமிழ்" },
  { say: "Please send me the bill.", heard: "தயவுசெய்து பில்லை அனுப்புங்கள்.", route: "English → தமிழ்" },
];

const STEPS: { icon: IconName; title: string; body: string }[] = [
  { icon: "call-outline", title: "Calls by number", body: "Verify your number by SMS in Settings when available. Friends can also call you by username." },
  { icon: "language-outline", title: "Pick your languages", body: "Choose what you speak and what you want to hear. They can differ." },
  { icon: "keypad-outline", title: "Dial a name or number", body: "Type a username or number, or tap a contact. Sync your phone contacts to find friends here." },
  { icon: "mic-outline", title: "Talk, then pause", body: "Say one sentence, pause for a breath, and the translation plays for them." },
];

const TIPS = [
  "Pause after each sentence. Translation starts when you stop.",
  "Use earphones so the app never hears the translated voice as you.",
  "Stay in a quiet place, close to the microphone.",
  "In Settings, set the original voice to Off to hear only the translation.",
  "Wait for the translation to finish before you answer, like a walkie-talkie.",
];

/** One sentence's journey, looping: listen, write down, translate, speak. */
function Demo() {
  const [tick, setTick] = useState(0);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduced);
  }, []);
  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => setTick((t) => t + 1), 1300);
    return () => clearInterval(id);
  }, [reduced]);

  const cycle = STAGES.length + 1;
  const sample = SAMPLES[Math.floor(tick / cycle) % SAMPLES.length];
  const stage = reduced ? STAGES.length - 1 : tick % cycle;
  const heard = reduced || stage >= 3;

  return (
    <Card>
      <Text style={{ fontSize: 11, fontFamily: fonts.sansBold, color: colors.muted, letterSpacing: 1 }}>YOU SAY · {sample.route.split(" → ")[0]}</Text>
      <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 16, backgroundColor: "#fff", padding: 12, marginTop: 6, marginBottom: 12, opacity: reduced || stage >= 0 ? 1 : 0.5 }}>
        <Text style={{ fontSize: 17, lineHeight: 26, fontFamily: fonts.sansBold, color: colors.ink }}>{sample.say}</Text>
      </View>
      <View style={{ flexDirection: "row", gap: 8, justifyContent: "center", marginBottom: 12 }} accessibilityLabel="Steps: listening, writing it down, translating, speaking">
        {STAGES.map((s, i) => {
          const on = reduced || stage === i;
          const done = !reduced && stage > i;
          return (
            <View key={s.key} style={{ alignItems: "center", width: 70 }}>
              <View
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: colors.line,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: on || done ? STAGE_TINTS[i] : colors.subtle,
                  opacity: on || done ? 1 : 0.55,
                  transform: [{ translateY: on && !reduced ? -4 : 0 }],
                }}
              >
                <Icon name={STAGE_ICONS[i]} size={21} />
              </View>
              <Text style={{ marginTop: 4, fontSize: 10.5, textAlign: "center", fontFamily: fonts.sansBold, color: on || done ? colors.ink : colors.muted }}>{s.label}</Text>
            </View>
          );
        })}
      </View>
      <Text style={{ fontSize: 11, fontFamily: fonts.sansBold, color: colors.muted, letterSpacing: 1 }}>THEY HEAR · {sample.route.split(" → ")[1]}</Text>
      <View style={{ borderWidth: 1, borderColor: colors.line, borderRadius: 16, backgroundColor: "#fff", padding: 12, marginTop: 6, opacity: heard ? 1 : 0.5 }}>
        <Text style={{ fontSize: 17, lineHeight: 26, fontFamily: fonts.sansBold, color: heard ? colors.ink : colors.muted }}>{heard ? sample.heard : "…"}</Text>
      </View>
      <Muted style={{ marginTop: 10, fontSize: 12 }}>Example sentences. Real timings vary with your internet.</Muted>
    </Card>
  );
}

/** A short guide: what happens to a sentence, a first call in four steps, and tips for the clearest, quickest translation. */
export default function HowItWorks() {
  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        <Text style={{ fontSize: 30, lineHeight: 36, fontFamily: fonts.displayBlack, color: colors.ink }}>Talk in yours. They hear theirs.</Text>
        <Muted style={{ marginTop: 6, marginBottom: 16 }}>You speak your language. Asta Talk listens, translates and says it aloud in theirs, one sentence at a time.</Muted>
        <Demo />

        <Text style={{ fontSize: 22, fontFamily: fonts.displayBlack, color: colors.ink, marginTop: 8, marginBottom: 10 }}>Your first call</Text>
        {STEPS.map((s, i) => (
          <Card key={s.title} style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
            <IconBadge name={s.icon} tone="brand" />
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontFamily: fonts.sansBold, color: colors.ink }}>
                {i + 1}. {s.title}
              </Text>
              <Muted style={{ marginTop: 2 }}>{s.body}</Muted>
            </View>
          </Card>
        ))}

        <Text style={{ fontSize: 22, fontFamily: fonts.displayBlack, color: colors.ink, marginTop: 8, marginBottom: 10 }}>Faster, clearer translation</Text>
        <Sticker bg={colors.brandSoft} style={{ padding: 14, gap: 8 }} outer={{ marginBottom: 16 }}>
          {TIPS.map((t) => (
            <View key={t} style={{ flexDirection: "row", gap: 8 }}>
              <Text style={{ color: colors.ink }}>•</Text>
              <Text style={{ flex: 1, color: colors.ink, lineHeight: 20 }}>{t}</Text>
            </View>
          ))}
        </Sticker>
        <Button label="Make a call" icon="call-outline" onPress={() => router.replace("/dial")} />
      </ScrollView>
    </Screen>
  );
}
