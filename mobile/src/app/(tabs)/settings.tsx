import { useEmailCode } from "../../lib/useEmailCode";
import { router } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, Switch, Text, View } from "react-native";

import { ApiError, api, type LanguageSelection } from "../../api";
import { useAuth } from "../../auth";
import { LANGUAGE_NAMES } from "../../lib/languages";
import { LegalLinks } from "../../components/LegalLinks";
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
  const { changePassword } = useAuth();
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
      await changePassword(oldPassword, newPassword);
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
  const [email, setEmail] = useState(user?.email_verification?.email ?? user?.email ?? "");
  const otp = useEmailCode(user?.email_verification);
  const { sentTo, code } = otp;
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const confirmed = !!user?.email_verified && email.trim().toLowerCase() === (user?.email ?? "").toLowerCase();

  const send = () => run(async () => {
    otp.begin(await api.requestEmailCode(email.trim()));
  }, "Could not send the code");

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
      <Muted style={{ marginBottom: 12 }}>{user?.email_verified ? "Your current recovery email stays active until you confirm a new address." : "Confirm your email to recover your account if you forget your password."}</Muted>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!sentTo ? (
        <>
          <Field label="Email address" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" value={email} onChangeText={setEmail} maxLength={254} />
          {confirmed ? (
            <Text style={{ fontWeight: "600" }}>Confirmed</Text>
          ) : (
            <Button
              label={email.trim().toLowerCase() === (user?.email ?? "").toLowerCase() ? "Email me a code" : "Send verification code"}
              busy={busy}
              disabled={!email.includes("@")}
              onPress={send}
            />
          )}
        </>
      ) : (
        <>
          <Muted style={{ marginBottom: 8 }}>Code sent to {sentTo}.</Muted>
          <Muted style={{marginBottom:8}}>{otp.hint}</Muted>
          <Field label="Email code" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" value={code} onChangeText={otp.enter} />
          <Button
            label="Confirm email"
            busy={busy}
            disabled={otp.expired || code.trim().length < 4}
            onPress={() =>
              run(async () => {
                const updated = await api.verifyEmail(code.trim());
                setEmail(updated.email ?? "");
                await refresh();
                otp.begin();

              }, "Could not verify the code")
            }
          />
          <Button label={otp.resendLabel} variant="secondary" disabled={busy || otp.wait > 0} onPress={send} style={{ marginTop: 10 }} />
          <Button label="Change email" variant="secondary" disabled={busy} onPress={() => { otp.begin();  setError(""); }} style={{ marginTop: 10 }} />
        </>
      )}
    </View>
  );
}

function PhoneCard() {
  const { user, refresh } = useAuth();
  const current = user?.phone_number;
  const hint = user?.unverified_phone;
  const [number, setNumber] = useState(hint ?? "");
  const [editing, setEditing] = useState(false);
  const [sent, setSent] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setSeconds(s => Math.max(0,s-1)),1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  async function run(action: "send" | "confirm" | "remove") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "send") {
        const result = await api.requestPhoneCode(number.trim());
        setSent(result.sent_to);
        setSeconds(60);
      } else {
        if (action === "confirm") await api.verifyPhone(sent,code);
        else await api.removePhone();
        setNumber("");
        setEditing(false);
        setSent("");
        await refresh();
      }
      setCode("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update your number. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{paddingVertical:18,borderTopWidth:1,borderColor:colors.line,gap:10}}>
      <Text style={styles.label}>Reach me by phone</Text>
      {current ? <Text style={{color:colors.accent}}>Verified · {current}</Text> : null}
      {hint ? <Muted>{hint} is unverified. Calls to this number are off.</Muted> : null}
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!user?.phone_verification_enabled ? <Muted>SMS verification is unavailable. Friends can call you by username.</Muted> :
        current && !editing ? <Button label="Change number" variant="secondary" onPress={() => setEditing(true)}/> : sent ? <>
          <Muted>Enter the SMS code sent to {sent}. It expires within 10 minutes.</Muted>
          <Field label="SMS code" keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" value={code} onChangeText={v => setCode(v.replace(/\D/g,""))} maxLength={10} />
          <Button label="Verify number" busy={busy} disabled={code.length < 4} onPress={() => void run("confirm")}/>
          <Button label={seconds ? "Resend in " + seconds + "s" : "Resend code"} variant="secondary" disabled={busy || seconds > 0} onPress={() => void run("send")}/>
          <Button label="Edit number" variant="secondary" disabled={busy} onPress={() => { setSent(""); setCode(""); setError(""); }}/>
        </> : <>
          <Field label={current ? "New mobile number" : "Mobile number (optional)"} keyboardType="phone-pad" autoComplete="tel" value={number} editable={!busy} onChangeText={setNumber} maxLength={20} placeholder="+91 98765 43210" />
          <Muted>We send your number to Twilio for SMS verification. Once verified, people with your number can find and call you in Asta Talk.</Muted>
          <Button label="Send SMS code" busy={busy} disabled={number.trim().length < 8 || number.trim() === current} onPress={() => void run("send")}/>
        </>}
      {editing ? <Button label="Back" variant="secondary" disabled={busy} onPress={() => { setEditing(false); setNumber(""); setSent(""); setCode(""); setError(""); }}/> : null}
      {!editing && (current || hint) ? <Button label="Remove saved number" variant="secondary" disabled={busy} onPress={() => Alert.alert("Remove saved number?", "Any pending verification will be cancelled.", [
        {text:"Cancel",style:"cancel"}, {text:"Remove",style:"destructive",onPress:() => void run("remove")},
      ])}/> : null}
    </View>
  );
}

function DeleteAccountCard() {
  const { user, deleteAccount } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (user?.is_staff) return null; // the server refuses it for administrators

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await deleteAccount(password);
      router.replace("/login");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the account");
      setBusy(false);
    }
  }

  return (
    <View style={{ paddingVertical: 18, marginTop: 10, borderTopWidth: 1, borderColor: colors.line, gap: 10 }}>
      <Text style={styles.label}>Delete account</Text>
      <Muted>Removes your profile, contacts, meetings, recordings and paid days for good. The other person keeps their own record of your calls.</Muted>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {!open ? <Button label="Delete my account" variant="secondary" onPress={() => setOpen(true)} /> : <>
        <Field label="Your password" secureTextEntry autoCapitalize="none" autoComplete="current-password" value={password} onChangeText={setPassword} maxLength={128} />
        <Button label="Delete for good" variant="danger" busy={busy} disabled={!password} onPress={() => Alert.alert("Delete your account?", "This cannot be undone.", [
          { text: "Cancel", style: "cancel" },
          { text: "Delete", style: "destructive", onPress: () => void remove() },
        ])} />
        <Button label="Cancel" variant="secondary" disabled={busy} onPress={() => { setOpen(false); setPassword(""); setError(""); }} />
      </>}
    </View>
  );
}

/** The robot helper: whether it is shown, and whether "call Ravi" dials without a tap on Call. */
function RobotCard() {
  const { user, updatePreferences } = useAuth();
  const [error, setError] = useState("");
  const prefs = user!.preferences;
  const robot = prefs.assistant_robot ?? true;
  const auto = prefs.assistant_auto_call ?? false;

  async function change(next: { assistant_robot?: boolean; assistant_auto_call?: boolean }, before: typeof next) {
    setError("");
    try {
      await updatePreferences(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save");
      void updatePreferences(before).catch(() => undefined); // show what the server still has
    }
  }

  return (
    <View style={{paddingVertical:18,borderTopWidth:1,borderColor:colors.line}}>
      <Text style={styles.label}>Robot helper</Text>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <Text style={{ flex: 1, color: colors.ink }}>Show the robot on the app’s screens</Text>
        <Switch accessibilityLabel="Show the robot" value={robot} onValueChange={(v) => void change({ assistant_robot: v }, { assistant_robot: robot })} trackColor={{ true: colors.brand }} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14 }}>
        <Text style={{ flex: 1, color: colors.ink }}>Call without asking</Text>
        <Switch accessibilityLabel="Call without asking" value={auto} onValueChange={(v) => void change({ assistant_auto_call: v }, { assistant_auto_call: auto })} trackColor={{ true: colors.brand }} />
      </View>
      <Muted style={{ marginTop: 6 }}>
        {auto ? "Say “call Ravi” and the call starts straight away. If more than one Ravi matches, the robot asks first." : "Say “call Ravi” and the robot fills in Dial. You press Call."}
      </Muted>
    </View>
  );
}

export default function Settings() {
  const { user, refresh, signOut } = useAuth();
  const prefs = user!.preferences;
  const [name, setName] = useState(prefs.display_name);
  // Unsaved edits only: these can also change from the dialer or a call while this tab stays open.
  const [selDraft, setSel] = useState<LanguageSelection | null>(null);
  const [volumeDraft, setVolume] = useState<number | null>(null);
  const sel = selDraft ?? { spoken_language: prefs.spoken_language, listen_language: prefs.listen_language, voice: prefs.voice };
  const volume = volumeDraft ?? prefs.original_voice_volume;
  const [subtitles, setSubtitles] = useState(prefs.show_subtitles);
  const [usage, setUsage] = useState<UsageSummary | null>();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [section,setSection] = useState<Section>(user?.email_verification && !user.email_verified ? "Security" : "Profile");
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
      if (section === "Voice") {
        setSel(null);
        setVolume(null);
      }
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
          <RobotCard/>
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
        <LegalLinks />
        <DeleteAccountCard />
        </View>
      </ScrollView>
    </Screen>
  );
}
