import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";

import { ApiError, api, type LanguageSelection } from "../../api";
import { useAuth } from "../../auth";
import { OriginalVoicePicker } from "../../components/CallOptions";
import { LanguagePicker } from "../../components/LanguagePicker";
import { PlanCard } from "../../components/PlanCard";
import { Banner, Button, Card, Field, ListItem, Muted, Screen, colors, styles } from "../../components/ui";
import { getApiUrl } from "../../config";
import type { UsageSummary } from "../../types";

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
    <Card>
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
          <Button label="Cancel" variant="secondary" onPress={() => { setOpen(false); setError(""); }} style={{ marginTop: 10 }} />
        </>
      )}
    </Card>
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
    <Card>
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
          <Button label="Change email" variant="secondary" onPress={() => setSentTo("")} style={{ marginTop: 10 }} />
        </>
      )}
    </Card>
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
    <Card>
      <Text style={styles.label}>Mobile number</Text>
      <Muted style={{ marginBottom: 8 }}>Save your number so people can call you on Asta Talk by dialling it. The first account to save a number keeps it.</Muted>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      <Field label="Mobile number" keyboardType="phone-pad" autoComplete="tel" value={number} onChangeText={setNumber} maxLength={20} placeholder="98765 43210" />
      <Button label="Save number" busy={busy} disabled={number.trim().length < 8} onPress={() => run(() => api.savePhone(number.trim()), "Could not save the number")} />
      {user?.phone_number ? <Button label="Remove" variant="secondary" onPress={() => run(() => api.removePhone(), "Could not remove the number")} style={{ marginTop: 10 }} /> : null}
    </Card>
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
    <Card>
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
    </Card>
  );
}

export default function Settings() {
  const { user, updatePreferences, signOut } = useAuth();
  const prefs = user!.preferences;
  const [name, setName] = useState(prefs.display_name);
  // Unsaved edits only: these can also change from the dialer or a call while this tab stays open.
  const [selDraft, setSel] = useState<LanguageSelection | null>(null);
  const [volumeDraft, setVolume] = useState<number | null>(null);
  const sel = selDraft ?? { spoken_language: prefs.spoken_language, listen_language: prefs.listen_language };
  const volume = volumeDraft ?? prefs.original_voice_volume;
  const [subtitles, setSubtitles] = useState(prefs.show_subtitles);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    api.usage().then(setUsage).catch(() => undefined);
  }, []);

  async function save() {
    try {
      await updatePreferences({ display_name: name, ...sel, original_voice_volume: volume, show_subtitles: subtitles });
      setSel(null);
      setVolume(null);
      setMsg("Saved");
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : "Could not save");
    }
  }

  return (
    <Screen>
      <ScrollView>
        <PlanCard />
        <EmailCard />
        <PhoneCard />
        <PasswordCard />
        <RobotCard />
        {msg ? <Banner tone="info">{msg}</Banner> : null}
        <Card>
          <Field label="Name shown on calls" value={name} onChangeText={setName} maxLength={60} />
          <LanguagePicker value={sel} onChange={setSel} />
          <View style={{ marginTop: 16 }}>
            <OriginalVoicePicker value={volume} onChange={setVolume} />
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16 }}>
            <Text style={styles.label}>Show live subtitles</Text>
            <Switch value={subtitles} onValueChange={setSubtitles} trackColor={{ true: colors.brand }} />
          </View>
          <Button label="Save" onPress={save} style={{ marginTop: 14 }} />
        </Card>
        {usage && (
          <Card>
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
          </Card>
        )}
        <Card>
          <ListItem
            icon="server-outline"
            title="Server settings"
            subtitle={getApiUrl().replace(/^https?:\/\//, "")}
            onPress={() => router.push("/server")}
            last
          />
        </Card>
        <Button
          label="Sign out"
          variant="secondary"
          onPress={async () => {
            await signOut();
            router.replace("/login");
          }}
        />
        <Muted style={{ marginTop: 14, textAlign: "center" }}>
          AI translations can contain mistakes. Calls are not recorded unless every participant chooses to save the transcript.
        </Muted>
      </ScrollView>
    </Screen>
  );
}
