import { router } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, Switch, Text, View } from "react-native";

import { ApiError, api, type LanguageSelection } from "../../api";
import { useAuth } from "../../auth";
import { LANGUAGE_NAMES } from "../../lib/languages";
import { PlanCard } from "../../components/PlanCard";
import { Banner, Button, Field, ListItem, Muted, Screen, colors, styles } from "../../components/ui";
import { getApiUrl } from "../../config";
import type { UsageSummary } from "../../types";

const sections = ["Profile", "Voice", "Security", "Usage"] as const;
type Section = typeof sections[number];

function Choices({title, options, value, change}: {title:string; options:Record<string,string>; value:string; change:(key:string)=>void}) {
  return <View style={{marginBottom:18}}>
    <Text style={styles.label}>{title}</Text>
    <View style={{flexDirection:"row", flexWrap:"wrap", gap:6}}>
      {Object.entries(options).map(([key,label]) => (
        <Pressable key={key} accessibilityRole="radio" accessibilityState={{selected:value === key}}
          onPress={() => change(key)} style={{minHeight:44,justifyContent:"center",paddingHorizontal:13,borderRadius:22,backgroundColor:key === value ? colors.brand : colors.subtle}}>
          <Text style={{fontWeight:"600",color:key === value ? "#fff" : colors.ink}}>{label}</Text>
        </Pressable>
      ))}
    </View>
  </View>;
}

function PasswordCard() {
  const [open, setOpen] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await api.changePassword(oldPassword, newPassword);
      setOldPassword("");
      setNewPassword("");
      setOpen(false);
      setMsg("Password changed.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not change the password");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{paddingVertical:18,borderTopWidth:1,borderColor:colors.line}}>
      <Text style={styles.label}>Password</Text>
      {msg ? <Muted style={{ marginBottom: 8 }}>{msg}</Muted> : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!open ? (
        <Button label="Change password" variant="secondary" onPress={() => { setOpen(true); setMsg(""); }} />
      ) : (
        <>
          <Field label="Current password" secureTextEntry autoCapitalize="none" autoComplete="current-password" value={oldPassword} onChangeText={setOldPassword} maxLength={128} />
          <Field label="New password (8+ characters)" secureTextEntry autoCapitalize="none" autoComplete="new-password" value={newPassword} onChangeText={setNewPassword} maxLength={128} />
          <Button label="Save password" busy={busy} disabled={!oldPassword || newPassword.length < 8} onPress={submit} />
          <Button label="Cancel" variant="secondary" onPress={() => { setOpen(false); setOldPassword(""); setNewPassword(""); setError(""); }} style={{ marginTop: 10 }} />
        </>
      )}
    </View>
  );
}

function EmailCard() {
  const { user, refresh } = useAuth();
  const [email, setEmail] = useState(user?.email ?? "");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmed = !!user?.email_verified && email.trim().toLowerCase() === (user?.email ?? "").toLowerCase();

  async function run(fn: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{paddingVertical:18,borderTopWidth:1,borderColor:colors.line}}>
      <Text style={styles.label}>Email</Text>
      <Muted style={{ marginBottom: 12 }}>Confirm your email so you can reset a forgotten password. We send a code to it.</Muted>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!sentTo ? (
        <>
          <Field label="Email address" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" value={email} onChangeText={setEmail} maxLength={254} />
          {confirmed ? (
            <Text style={{ fontWeight: "600" }}>Confirmed</Text>
          ) : (
            <Button
              label={email.trim().toLowerCase() === (user?.email ?? "").toLowerCase() ? "Email me a code" : "Save and email me a code"}
              busy={busy}
              disabled={!email.includes("@")}
              onPress={() =>
                run(async () => {
                  const changed = email.trim().toLowerCase() !== (user?.email ?? "").toLowerCase();
                  setSentTo((await api.requestEmailCode(changed ? email.trim() : undefined)).sent_to);
                }, "Could not send the code")
              }
            />
          )}
        </>
      ) : (
        <>
          <Muted style={{ marginBottom: 8 }}>Code sent to {sentTo}.</Muted>
          <Field label="6-digit code" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" value={code} onChangeText={setCode} maxLength={8} />
          <Button
            label="Confirm email"
            busy={busy}
            disabled={code.trim().length < 4}
            onPress={() =>
              run(async () => {
                await api.verifyEmail(code.trim());
                await refresh();
                setSentTo("");
                setCode("");
              }, "Could not verify the code")
            }
          />
          <Button label="Change email" variant="secondary" onPress={() => { setSentTo(""); setCode(""); setError(""); }} style={{ marginTop: 10 }} />
        </>
      )}
    </View>
  );
}

function PhoneCard() {
  const { user, refresh } = useAuth();
  const [number, setNumber] = useState(user?.phone_number ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, fallback: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{paddingVertical:18,borderTopWidth:1,borderColor:colors.line}}>
      <Text style={styles.label}>Mobile number</Text>
      <Muted style={{ marginBottom: 8 }}>Save your number so people can call you on Asta Talk by dialling it. The first account to save a number keeps it.</Muted>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Field label="Mobile number" keyboardType="phone-pad" autoComplete="tel" value={number} onChangeText={setNumber} maxLength={20} placeholder="98765 43210" />
      <Button label="Save number" busy={busy} disabled={number.trim().length < 8 || number.trim() === user?.phone_number} onPress={() => run(() => api.savePhone(number.trim()), "Could not save the number")} />
      {user?.phone_number ? <Button label="Remove" variant="secondary" onPress={() => run(() => api.removePhone(), "Could not remove the number")} style={{ marginTop: 10 }} /> : null}
    </View>
  );
}

export default function Settings() {
  const { user, refresh, signOut } = useAuth();
  const prefs = user!.preferences;
  const [name, setName] = useState(prefs.display_name);
  const [sel, setSel] = useState<LanguageSelection>({ spoken_language: prefs.spoken_language, listen_language: prefs.listen_language, voice: prefs.voice });
  const [volume, setVolume] = useState(prefs.original_voice_volume);
  const [subtitles, setSubtitles] = useState(prefs.show_subtitles);
  const [usage, setUsage] = useState<UsageSummary | null>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [section,setSection] = useState<Section>("Profile");
  const [voices,setVoices] = useState<string[]>([]);
  const [saving,setSaving] = useState(false);
  const [result,setResult] = useState<{section:Section; message:string; failed:boolean}>();
  const profileDirty = name !== prefs.display_name;
  const voiceDirty = sel.spoken_language !== prefs.spoken_language || sel.listen_language !== prefs.listen_language ||
    sel.voice !== prefs.voice || volume !== prefs.original_voice_volume || subtitles !== prefs.show_subtitles;

  useEffect(() => {
    api.usage().then(setUsage).catch(() => setUsage(null));
    api.config().then(data => setVoices(data.voices)).catch(() => undefined);
  }, []);

  async function save() {
    if (saving) return;
    setSaving(true);
    setResult(undefined);
    try {
      const updated = await api.savePreferences(section === "Profile" ? {display_name:name.trim()} :
        {...sel, original_voice_volume:volume, show_subtitles:subtitles});
      if (section === "Profile") setName(updated.display_name);
      await refresh();
      setResult({section, message:"Saved", failed:false});
    } catch (err) {
      setResult({section, message:err instanceof ApiError ? err.message : "Could not save", failed:true});
    } finally {
      setSaving(false);
    }
  }

  function actions(id: Section, dirty: boolean) {
    return <View style={{gap:10,marginVertical:14}}>
      {result?.section === id && (result.failed || !dirty) && <Banner tone={result.failed ? "danger" : "info"}>{result.message}</Banner>}
      <Button label={id === "Profile" ? "Save name" : "Save preferences"} busy={saving} disabled={!dirty} onPress={save}/>
    </View>;
  }

  const label = prefs.display_name || user!.username;
  return (
    <Screen>
      <View style={{flexDirection:"row",alignItems:"center",gap:12,marginBottom:14}}>
        <View style={{width:48,height:48,borderRadius:24,backgroundColor:colors.brand,alignItems:"center",justifyContent:"center"}}>
          <Text style={{color:"#fff",fontWeight:"700",fontSize:21}}>{Array.from(label)[0]?.toUpperCase()}</Text>
        </View>
        <View style={{flex:1}}>
          <Text numberOfLines={1} style={{fontSize:19,fontWeight:"700",color:colors.ink}}>{label}</Text>
          <Text numberOfLines={1} style={styles.muted}>@{user!.username}</Text>
        </View>
      </View>
      <View accessibilityRole="tablist" style={{flexDirection:"row",borderBottomWidth:1,borderColor:colors.line}}>
        {sections.map(id => <Pressable key={id} accessibilityRole="tab" accessibilityState={{selected:id === section}}
          onPress={() => { scroll.current?.scrollTo({y:0, animated:false}); setSection(id); }} style={{flex:1,minHeight:46,alignItems:"center",justifyContent:"center",borderBottomWidth:2,borderBottomColor:id === section ? colors.brand : "transparent"}}>
          <Text style={{fontWeight:"700",fontSize:13,color:id === section ? colors.brand : colors.muted}}>{id}{(id === "Profile" && profileDirty || id === "Voice" && voiceDirty) ? " •" : ""}</Text>
        </Pressable>)}
      </View>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={{paddingBottom:32}}>
        <View style={{display:section === "Profile" ? "flex" : "none",paddingTop:18}}>
          <Field label="Name shown on calls" value={name} editable={!saving} onChangeText={setName} maxLength={60} />
          {actions("Profile",profileDirty)}
          <PhoneCard key={user?.phone_number ?? "none"}/>
        </View>
        <View style={{display:section === "Voice" ? "flex" : "none",paddingTop:18}}>
          <Choices title="I speak" options={LANGUAGE_NAMES} value={sel.spoken_language} change={spoken_language => setSel({...sel,spoken_language})}/>
          <Choices title="I hear translations in" options={LANGUAGE_NAMES} value={sel.listen_language} change={listen_language => setSel({...sel,listen_language})}/>
          <Choices title="My translated voice" options={Object.fromEntries(["",...new Set([...voices,prefs.voice])].map(v => [v,v ? v[0].toUpperCase()+v.slice(1) : "Default"]))} value={sel.voice ?? ""} change={voice => setSel({...sel,voice})}/>
          <Choices title="Original voice under translation" options={Object.fromEntries([0,15,30,60,100,prefs.original_voice_volume].map(v => [v,v ? v+"%" : "Off"]))} value={String(volume)} change={v => setVolume(Number(v))}/>
          <View style={{flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}>
            <Text style={styles.label}>Show live subtitles</Text>
            <Switch accessibilityLabel="Show live subtitles" value={subtitles} onValueChange={setSubtitles} trackColor={{true:colors.brand}}/>
          </View>
          {actions("Voice",voiceDirty)}
        </View>
        <View style={{display:section === "Usage" ? "flex" : "none",paddingTop:18}}>
        <PlanCard />
        {!usage && <Muted>{usage === undefined ? "Loading usage…" : "Usage is unavailable."}</Muted>}
        {usage && (
          <View style={{paddingVertical:18,borderTopWidth:1,borderColor:colors.line}}>
            <Text style={styles.label}>Today’s usage (whole service)</Text>
            <Muted>
              Call time {Math.round(usage.today.call_seconds / 60)} / {Math.round(usage.daily_limits.call_seconds / 60)} min{"\n"}
              Speech recognised {Math.round(usage.today.stt_seconds)} / {usage.daily_limits.stt_seconds} s{"\n"}
              Translated {usage.today.translate_chars} / {usage.daily_limits.translate_chars} chars{"\n"}
              Synthesised {usage.today.tts_chars} / {usage.daily_limits.tts_chars} chars
            </Muted>
            <Muted style={{ marginTop: 8 }}>
              Your calls: {usage.mine.calls} · {Math.round(usage.mine.call_seconds / 60)} min
            </Muted>
          </View>
        )}
        </View>
        <View style={{display:section === "Security" ? "flex" : "none"}}>
          <EmailCard/>
          <PasswordCard/>
          <ListItem
            icon="server-outline"
            title="Server settings"
            subtitle={getApiUrl().replace(/^https?:\/\//, "")}
            onPress={() => router.push("/server")}
            last
          />
        <Button
          label="Sign out"
          variant="secondary"
          onPress={async () => {
            await signOut();
            router.replace("/login");
          }}
        />
        <Muted style={{ marginTop: 14, textAlign: "center" }}>
          AI translations can contain mistakes. Saving a call requires everyone’s consent.
        </Muted>
        </View>
      </ScrollView>
    </Screen>
  );
}
