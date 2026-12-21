import * as Contacts from "expo-contacts/legacy";
import { useState } from "react";
import { Text } from "react-native";

import { ApiError, contactsApi } from "../api";
import { Banner, Button, Card, Muted, styles } from "./ui";

const CHUNK = 500;

/** Reads the phone's address book (phone, SIM and Google accounts) and saves the people who are on Asta Talk. */
export function SyncContacts({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function sync() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== "granted") {
        setError("Contacts permission was not allowed. Turn it on for Asta Talk in your phone settings, then try again.");
        return;
      }
      const { data } = await Contacts.getContactsAsync({ fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name] });
      const items: { name: string; number: string }[] = [];
      for (const c of data) for (const p of c.phoneNumbers ?? []) if (p.number) items.push({ name: c.name ?? "", number: p.number });
      let added = 0;
      let notOnApp = 0;
      for (let i = 0; i < items.length; i += CHUNK) {
        const res = await contactsApi.sync(items.slice(i, i + CHUNK));
        added += res.added.length;
        notOnApp += res.not_on_app;
      }
      setMessage(
        items.length === 0
          ? "No phone numbers found in your contacts."
          : `${added} ${added === 1 ? "person" : "people"} from your contacts ${added === 1 ? "is" : "are"} on Asta Talk and ${added === 1 ? "was" : "were"} added. ${notOnApp} not on the app yet.`,
      );
      setOpen(false);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not sync your contacts. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <Text style={styles.label}>Find friends from your phone</Text>
      {error ? <Banner tone="danger">{error}</Banner> : null}
      {message ? <Banner tone="success">{message}</Banner> : null}
      {open ? (
        <>
          <Muted style={{ marginBottom: 10 }}>
            Asta Talk reads the phone numbers in your contacts (phone, SIM and Google) and sends them to the server only to find who is already on the app. People who are not on the app are not saved and the numbers are not kept.
          </Muted>
          <Button label="Allow and sync" busy={busy} onPress={sync} />
          <Button label="Cancel" variant="secondary" onPress={() => setOpen(false)} style={{ marginTop: 10 }} />
        </>
      ) : (
        <Button label="Sync phone contacts" variant="secondary" onPress={() => { setOpen(true); setMessage(""); setError(""); }} />
      )}
    </Card>
  );
}
