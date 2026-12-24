import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { assistantApi } from "../../api";
import { useAuth } from "../../auth";
import { Banner, Icon, Muted, colors, fonts, styles } from "../../components/ui";
import { useRobot } from "../../robot/RobotProvider";
import { FlatRobot, MOOD_TEXT, RobotTalk } from "../../robot/RobotTalk";
import { Scene3D } from "../../scene/Scene3D";
import type { AssistantConfig } from "../../types";

const EXAMPLES: Record<string, string[]> = {
  ta: ["ரவிக்கு கால் பண்ணு", "“நீங்க எங்க இருக்கீங்க?” இதை Hindi-ல சொல்லு", "ஒரு photo-வை translate பண்ணணும்", "Password எங்க மாத்துறது?"],
  hi: ["रवि को कॉल करो", "“आप कहाँ हैं?” इसे Tamil में बोलो", "एक फोटो का अनुवाद करना है", "पासवर्ड कहाँ बदलूँ?"],
  en: ["Call Ravi", "Say “Where are you?” in Tamil", "I want to translate a photo", "Where do I change my password?"],
};

/** The robot full size. It does what you say; the same robot floats over the other screens. */
export default function AssistantScreen() {
  const { user } = useAuth();
  const robot = useRobot();
  const [config, setConfig] = useState<AssistantConfig | null>(null);
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    assistantApi.config().then(setConfig).catch(() => setError("Could not reach the server."));
  }, []);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  const off = config !== null && !config.enabled;
  const listening = robot.mood === "listening";
  const busy = robot.mood === "thinking";
  const quiet = !robot.heard && !robot.said && !robot.error;

  function send(text: string) {
    setDraft("");
    robot.ask(text);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.canvas }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, flexGrow: 1 }}>
        {off ? <Banner tone="warn">The assistant is not configured on the server yet (an Anthropic or Groq API key).</Banner> : null}
        {error ? <Banner tone="danger">{error}</Banner> : null}
        <Pressable onPress={robot.tapMic} disabled={off || busy} accessibilityRole="button" accessibilityLabel={`Robot helper. ${MOOD_TEXT[robot.mood]}`}>
          {/* Unmounted when another tab is open, so only one 3D scene runs at a time. */}
          <View style={{ height: 280 }}>{focused ? <Scene3D state={{ kind: "robot", state: robot.mood }} fallback={<FlatRobot size={160} />} style={{ flex: 1 }} /> : null}</View>
          <View style={{ alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 8, minHeight: 50, paddingHorizontal: 20, borderRadius: 999, borderWidth: 2.5, borderColor: colors.ink, backgroundColor: listening ? colors.chilli : colors.saffron, opacity: off ? 0.5 : 1 }}>
            <Icon name={listening ? "stop" : "mic"} size={20} color={listening ? "#fff" : colors.ink} />
            <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: listening ? "#fff" : colors.ink }}>{MOOD_TEXT[robot.mood]}</Text>
          </View>
        </Pressable>

        {quiet ? (
          <View style={{ gap: 8 }}>
            <Muted>Try saying:</Muted>
            {(EXAMPLES[(user?.preferences.spoken_language ?? "en").slice(0, 2)] ?? EXAMPLES.en).map((s) => (
              <Text key={s} style={{ fontSize: 15, lineHeight: 22, color: colors.ink, fontFamily: fonts.sans }}>
                {s}
              </Text>
            ))}
          </View>
        ) : (
          <View style={[styles.card, { padding: 14 }]}>
            <RobotTalk />
          </View>
        )}
      </ScrollView>

      <View style={{ flexDirection: "row", gap: 8, padding: 12, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, alignItems: "center" }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={() => send(draft)}
          placeholder="Or type it here"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Type a request for the robot"
          maxLength={1000}
          editable={!off}
          returnKeyType="send"
          style={[styles.input, { flex: 1 }]}
        />
        <Pressable
          onPress={() => send(draft)}
          disabled={off || busy || !draft.trim()}
          accessibilityRole="button"
          accessibilityLabel="Send"
          style={{ height: 48, width: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand, opacity: off || busy || !draft.trim() ? 0.5 : 1 }}
        >
          <Icon name="arrow-up" size={22} color="#fff" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
