import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";

import { ApiError, api, type LanguageSelection } from "../../api";
import { useAuth } from "../../auth";
import { LanguagePicker } from "../../components/LanguagePicker";
import { PlanCard } from "../../components/PlanCard";
import { Banner, Button, Card, Field, ListItem, Muted, Screen, colors, styles } from "../../components/ui";
import { getApiUrl } from "../../config";
import type { UsageSummary } from "../../types";

const VOLUMES = [0, 15, 30, 60];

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

export default function Settings() {
  const { user, refresh, signOut } = useAuth();
  const prefs = user!.preferences;
  const [name, setName] = useState(prefs.display_name);
  const [sel, setSel] = useState<LanguageSelection>({ spoken_language: prefs.spoken_language, listen_language: prefs.listen_language });
  const [volume, setVolume] = useState(prefs.original_voice_volume);
  const [subtitles, setSubtitles] = useState(prefs.show_subtitles);
  const [usage, setUsage] = useState<UsageSummary | null>(null);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    api.usage().then(setUsage).catch(() => undefined);
  }, []);

  async function save() {
    try {
      await api.savePreferences({ display_name: name, ...sel, original_voice_volume: volume, show_subtitles: subtitles });
      await refresh();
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
        {msg ? <Banner tone="info">{msg}</Banner> : null}
        <Card>
          <Field label="Name shown on calls" value={name} onChangeText={setName} maxLength={60} />
          <LanguagePicker value={sel} onChange={setSel} />
          <Text style={[styles.label, { marginTop: 16 }]}>Other person’s original voice under the translation</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {VOLUMES.map((v) => (
              <Button key={v} label={v === 0 ? "Off" : `${v}%`} variant={v === volume ? "primary" : "secondary"} onPress={() => setVolume(v)} style={{ flex: 1, minHeight: 40 }} />
            ))}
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
