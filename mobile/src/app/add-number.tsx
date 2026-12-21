import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, Text } from "react-native";

import { ApiError, api } from "../api";
import { useAuth } from "../auth";
import { Banner, Button, Card, Field, Muted, Screen, colors, fonts } from "../components/ui";

/** Shown to a signed-in account that has no mobile number yet; the app opens once one is saved. */
export default function AddNumber() {
  const { refresh, signOut } = useAuth();
  const [number, setNumber] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api.savePhone(number.trim());
      await refresh();
      router.replace("/home");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the number");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen style={{ padding: 0 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingTop: 64 }}>
        <Text style={{ fontSize: 30, fontFamily: fonts.displayBlack, color: colors.ink, lineHeight: 36 }}>Add your mobile number</Text>
        <Muted style={{ marginBottom: 16 }}>Friends use it to call you on Asta Talk. You need it to continue. The first account to save a number keeps it.</Muted>
        <Card>
          {error ? <Banner tone="danger">{error}</Banner> : null}
          <Field label="Mobile number" keyboardType="phone-pad" autoComplete="tel" value={number} onChangeText={setNumber} maxLength={20} placeholder="98765 43210" />
          <Button label="Save and continue" busy={busy} disabled={number.trim().length < 8} onPress={save} />
          <Button label="Sign out" variant="secondary" onPress={() => void signOut()} style={{ marginTop: 10 }} />
        </Card>
      </ScrollView>
    </Screen>
  );
}
