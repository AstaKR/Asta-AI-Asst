import * as Clipboard from "expo-clipboard";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from "react-native";

import { ApiError, assistantApi, quickSpeakApi } from "../../api";
import { useAuth } from "../../auth";
import { AstaBot } from "../../components/AstaBot";
import { Banner, Muted, colors, styles, Icon } from "../../components/ui";
import { useQuickTranslate } from "../../hooks/useQuickTranslate";
import { MEETING_LANGUAGES } from "../../lib/meetings";
import type { AssistantConfig, ChatMessage } from "../../types";

const SUGGESTIONS = [
  "How do I say “Where is the hospital?” in Hindi?",
  "Write a polite Tamil message saying I will be 10 minutes late",
  "What is the difference between நன்றி and ரொம்ப நன்றி?",
  "How do I translate a phone call with this app?",
];
// Keep requests small: the server accepts up to 20 messages; older turns are dropped first.
const MAX_HISTORY = 19;
const MAX_SPEAK_CHARS = 1000;

/** AI language assistant (Claude, or a local model on the server). The conversation stays on the phone; the server does not store it. */
export default function AssistantScreen() {
  const [config, setConfig] = useState<AssistantConfig | null>(null);
  const {user} = useAuth();
  const [attempt,setAttempt] = useState(0);
  const [language, setLanguage] = useState(user?.preferences.spoken_language.split("-")[0] || "en");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [speaking, setSpeaking] = useState<number | null>(null);
  const [error, setError] = useState("");
  const list = useRef<FlatList<ChatMessage>>(null);
  const mic = useQuickTranslate();
  const { discard, stopPlayback } = mic;
  const [playing, setPlaying] = useState(false);
  const [replyLanguages, setReplyLanguages] = useState<Record<number,string>>({});
  const generation = useRef(0);
  const locked = sending || mic.opening || !!mic.busy || !!mic.recording || speaking !== null;
  const mood = playing ? "speaking" : mic.recording ? "listening" : sending || mic.busy || speaking !== null ? "thinking" : undefined;
  const stopVoice = useCallback(() => {
    generation.current++;
    stopPlayback();
    setPlaying(false);
    setSpeaking(null);
  }, [stopPlayback]);

  useFocusEffect(useCallback(() => () => {
    stopVoice();
    void discard();
  }, [stopVoice, discard]));

  useEffect(() => {
    let active = true;
    assistantApi.config().then(data => { if (active) setConfig(data); })
      .catch(() => { if (active) setError("Could not reach the server."); });
    return () => { active = false; };
  }, [attempt]);

  async function send(text: string) {
    const content = text.trim();
    if (!content || locked || !config?.enabled) return;
    mic.setError("");
    const next: ChatMessage[] = [...messages, { role: "user", content }];
    setMessages(next);
    setDraft("");
    setSending(true);
    setError("");
    try {
      // The history sent must start with a user turn.
      let history = next.slice(-MAX_HISTORY);
      while (history[0]?.role !== "user") history = history.slice(1);
      while (history.length > 1 && (history.some(m => m.content.length > 4000) || history.reduce((n,m) => n + m.content.length,0) > 20000)) history.splice(0,2);
      const { reply } = await assistantApi.chat(history, language);
      setReplyLanguages(previous => ({...previous,[next.length]:language}));
      setMessages([...next, { role: "assistant", content: reply }]);
    } catch (err) {
      setMessages(messages); // take the unanswered question back out so it can be retried
      setDraft(text);
      setError(err instanceof ApiError ? err.message : "The assistant could not answer.");
    } finally {
      setSending(false);
    }
  }

  async function speak(index: number) {
    if (speaking === index) return stopVoice();
    if (locked) return;
    const id = ++generation.current;
    setSpeaking(index);
    mic.setError("");
    setError("");
    try {
      const text = messages[index].content.slice(0, MAX_SPEAK_CHARS);
      const lang = replyLanguages[index] ?? language;
      const result = await quickSpeakApi.speak({text, language:lang});
      if (id !== generation.current) return;
      if (!result.audio) throw new Error("Voice unavailable");
      await mic.play(result, state => {
        if (id !== generation.current) return;
        setPlaying(state === "playing");
        if (state === "ended") setSpeaking(null);
      });
    } catch (err) {
      if (id === generation.current) {
        stopVoice();
        setError(err instanceof ApiError ? err.message : "Could not play the answer.");
      }
    }
  }

  async function releaseMic() {
    const id = generation.current;
    const result = await mic.stop({source_language:"auto",target_language:language,speak:false,transcribe_only:true});
    if (id !== generation.current || !result) return;
    const combined = [draft.trim(),result.original].filter(Boolean).join(" ");
    setDraft(combined.slice(0,4000));
    if (combined.length > 4000) setError("Only the first 4,000 characters fit. Review your draft.");
  }

  const disabled = !config?.enabled;
  const shownError = error || mic.error;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.canvas }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Muted>Answer in</Muted>
          {MEETING_LANGUAGES.map((l) => (
            <Pressable
              key={l.code}
              disabled={locked}
              onPress={() => setLanguage(l.code)}
              accessibilityRole="radio"
              accessibilityState={{ selected: language === l.code }}
              style={{ paddingHorizontal: 8, justifyContent:"center", minHeight:44, borderBottomWidth:2, borderBottomColor:language === l.code ? colors.brand : "transparent" }}
            >
              <Text style={{ fontWeight: "600", color: language === l.code ? colors.brand : colors.ink }}>{l.native}</Text>
            </Pressable>
          ))}
        </View>
        <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <AstaBot active={!!mood} mood={mood} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 20, fontWeight: "700", color: colors.ink }}>Asta</Text>
            <Muted>{sending ? "Thinking…" : mic.opening ? "Opening microphone…" : mic.busy ? "Transcribing…" : mic.recording ? "Listening…" : playing ? "Speaking…" : speaking !== null ? "Preparing voice…" : config?.enabled ? "Your language assistant" : config ? "AI chat is unavailable" : "Checking connection…"}</Muted>
          </View>
          {messages.length > 0 && <Pressable accessibilityRole="button" disabled={locked} onPress={() => { setMessages([]); setError(""); setDraft(""); mic.setError(""); setReplyLanguages({}); }} style={{ paddingVertical: 14 }}>
            <Text style={{ color: colors.brand }}>New chat</Text>
          </Pressable>}
        </View>
        {!config && error && <Pressable accessibilityRole="button" style={{minHeight:44,justifyContent:"center"}} onPress={() => { setError(""); setAttempt(v => v+1); }}>
          <Text style={{color:colors.brand,fontWeight:"600"}}>Retry connection</Text>
        </Pressable>}
        {shownError ? <Banner tone="danger">{shownError}</Banner> : null}
      </View>

      <FlatList
        ref={list}
        data={messages}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}
        onContentSizeChange={() => { if (messages.length) list.current?.scrollToEnd({ animated: true }); }}
        ListEmptyComponent={
          <View style={{gap:4}}>
            <Text style={{fontSize:24,fontWeight:"700",color:colors.ink,marginBottom:8}}>What would you like to say?</Text>
            <Muted>Choose a question to edit before sending.</Muted>
            {SUGGESTIONS.map((s) => (
              <Pressable key={s} onPress={() => setDraft(s)} disabled={disabled || locked || !!draft.trim()} style={{flexDirection:"row",gap:14,alignItems:"center",paddingVertical:16,borderBottomWidth:1,borderColor:colors.line,opacity:disabled || draft.trim() ? 0.55 : 1}}>
                <Text style={{flex:1,fontSize:16,lineHeight:23,color:colors.ink}}>{s}</Text>
                <Icon name="arrow-forward-outline" size={18} color={colors.brand}/>
              </Pressable>
            ))}
                  <Muted style={{marginTop:12}}>Voice clips are sent for transcription. Sending a question shares chat history with the AI service.</Muted>
          </View>
        }
        keyboardShouldPersistTaps="handled"
        renderItem={({ item, index }) => {
          const mine = item.role === "user";
          return (
            <View style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "88%" }}>
              <View style={{ backgroundColor: mine ? colors.brand : "transparent", borderRadius:16, padding:mine ? 12 : 0 }}>
                <Text style={{ color: mine ? "#fff" : colors.ink, fontSize: 16, lineHeight: 23 }} selectable>
                  {item.content}
                </Text>
              </View>
              {!mine && (
                <View style={{ flexDirection: "row", gap: 14, marginTop: 4, paddingLeft: 6 }}>
                  <Pressable onPress={() => void speak(index)} disabled={locked && speaking !== index} style={{minHeight:44,justifyContent:"center"}}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Icon name={speaking === index ? "stop-circle-outline" : "volume-high-outline"} size={16} color={colors.brand} />
                      <Text style={{ color: colors.brand, fontWeight: "600" }}>{speaking === index ? "Stop" : item.content.length > MAX_SPEAK_CHARS ? "Listen (1,000 chars)" : "Listen"}</Text>
                    </View>
                  </Pressable>
                  <Pressable style={{minHeight:44,justifyContent:"center"}} onPress={() => void Clipboard.setStringAsync(item.content)}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Icon name="copy-outline" size={16} color={colors.brand} />
                      <Text style={{ color: colors.brand, fontWeight: "600" }}>Copy</Text>
                    </View>
                  </Pressable>
                </View>
              )}
            </View>
          );
        }}
      />

      <View style={{ flexDirection: "row", gap: 8, padding: 12, borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, alignItems: "flex-end" }}>
        <Pressable
          onPress={() => {
            if (mic.recording) return void releaseMic();
            setError("");
            void mic.start("mic", () => void releaseMic());
          }}
          disabled={disabled || sending || mic.opening || Boolean(mic.busy) || speaking !== null}
          accessibilityLabel={mic.recording ? "Finish dictation" : "Dictate question"}
          style={{ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: mic.recording ? colors.danger : colors.accentSoft }}
        >
          {mic.busy ? <Text style={{ color: colors.accent }}>…</Text> : <Icon name={mic.recording ? "stop" : "mic-outline"} size={22} color={mic.recording ? "#fff" : colors.accent} />}
        </Pressable>
        <TextInput
          accessibilityLabel="Ask Asta"
          value={draft}
          onChangeText={setDraft}
          placeholder={mic.recording ? "Listening…" : "Ask the assistant…"}
          placeholderTextColor={colors.muted}
          multiline
          maxLength={4000}
          editable={!disabled && !locked}
          style={[styles.input, { flex: 1, maxHeight: 120 }]}
        />
        {mic.recording || mic.opening ? (
          <Pressable accessibilityLabel="Discard voice input" onPress={() => void discard()} style={{minHeight:48,justifyContent:"center"}}>
            <Text style={{color:colors.brand}}>Cancel</Text>
          </Pressable>
        ) : <Pressable
          onPress={() => void send(draft)}
          disabled={disabled || locked || !draft.trim()}
          accessibilityLabel="Send"
          style={{ height: 48, width: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand, opacity: disabled || locked || !draft.trim() ? 0.5 : 1 }}
        >
          <Icon name="arrow-up" size={22} color="#fff" />
        </Pressable>}
      </View>

    </KeyboardAvoidingView>
  );
}
