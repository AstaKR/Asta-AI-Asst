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
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState("");
  const [focused, setFocused] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    assistantApi.config()
      .then((data) => { if (active) setConfig(data); })
      .catch(() => { if (active) setError("Could not reach the server."); });
    return () => { active = false; };
  }, [attempt]);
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
    if (off || busy || !text.trim()) return;
    setDraft("");
    robot.ask(text);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.canvas }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14, flexGrow: 1 }}>
        {off ? <Banner tone="warn">The assistant is not configured on the server yet (a Groq or Anthropic API key).</Banner> : null}
        {error ? <Banner tone="danger">{error}</Banner> : null}
        {!config && error ? (
          <Pressable accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }} onPress={() => { setError(""); setAttempt((v) => v + 1); }}>
            <Text style={{ color: colors.brand, fontFamily: fonts.sansBold }}>Retry connection</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={robot.tapMic} disabled={off || busy} accessibilityRole="button" accessibilityLabel={`Robot helper. ${MOOD_TEXT[robot.mood]}`}>
          {/* Unmounted when another tab is open, so only one 3D scene runs at a time. */}
          <View style={{ height: 280 }}>{focused ? <Scene3D state={{ kind: "robot", state: robot.mood }} fallback={<FlatRobot size={160} />} style={{ flex: 1 }} /> : null}</View>
          <View style={{ alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 8, minHeight: 52, paddingHorizontal: 22, borderRadius: 999, backgroundColor: listening ? colors.danger : colors.brand, opacity: off ? 0.5 : 1 }}>
            <Icon name={listening ? "stop" : "mic"} size={20} color="#fff" />
            <Text style={{ fontFamily: fonts.sansBold, fontSize: 16, color: "#fff" }}>{MOOD_TEXT[robot.mood]}</Text>
          </View>
        </Pressable>
        {listening ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Discard what I said" onPress={robot.discard} style={{ minHeight: 44, alignSelf: "center", justifyContent: "center", paddingHorizontal: 16 }}>
            <Text style={{ color: colors.brand, fontFamily: fonts.sansBold }}>Cancel</Text>
          </Pressable>
        ) : null}

        {quiet ? (
          <View>
            <Muted>Try saying, or tap one to edit it:</Muted>
            {(EXAMPLES[(user?.preferences.spoken_language ?? "en").slice(0, 2)] ?? EXAMPLES.en).map((s) => (
              <Pressable key={s} accessibilityRole="button" disabled={off} onPress={() => setDraft(s)} style={{ flexDirection: "row", gap: 14, alignItems: "center", minHeight: 50, borderBottomWidth: 1, borderColor: colors.line }}>
                <Text style={{ flex: 1, fontSize: 15, lineHeight: 22, color: colors.ink, fontFamily: fonts.sans }}>{s}</Text>
                <Icon name="arrow-forward-outline" size={18} color={colors.brand} />
              </Pressable>
            ))}
            <Muted style={{ marginTop: 12, fontSize: 12 }}>Your voice is sent for transcription, and your request to the AI service.</Muted>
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
