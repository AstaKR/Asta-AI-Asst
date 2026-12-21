import { useRef, useState } from "react";

import { ApiError, contactsApi } from "../../api";
import { parseContactFile } from "../../lib/contactImport";

const CHUNK = 500;

/** Finds friends who are on Asta Talk from a contacts file exported from a phone or Google Contacts (.vcf or .csv). */
export function ImportContacts({ onDone }: { onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function onFile(file: File) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const items = parseContactFile(file.name, await file.text());
      if (items.length === 0) {
        setError("No phone numbers were found in that file. Export your contacts as vCard (.vcf) or Google CSV and try again.");
        return;
      }
      let added = 0;
      let notOnApp = 0;
      for (let i = 0; i < items.length; i += CHUNK) {
        const res = await contactsApi.sync(items.slice(i, i + CHUNK));
        added += res.added.length;
        notOnApp += res.not_on_app;
      }
      setMessage(`${added} ${added === 1 ? "person" : "people"} found on Asta Talk and added. ${notOnApp} not on the app yet.`);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not read that file.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <section className="card space-y-2 p-4" aria-label="Find friends from your contacts">
      <p className="eyebrow">Find friends from your contacts</p>
      <p className="text-sm text-muted">
        Export your contacts from your phone, SIM or Google Contacts as a .vcf or .csv file and choose it here. We only use the numbers to find people already on Asta Talk, and we do not keep the rest.
      </p>
      {error && <p className="text-sm font-medium text-danger" role="alert">{error}</p>}
      {message && <p className="text-sm font-medium text-ink" role="status">{message}</p>}
      <input ref={input} type="file" accept=".vcf,.csv,text/vcard,text/csv" hidden onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
      <button className="btn-ghost" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "Reading…" : "Choose contacts file"}
      </button>
    </section>
  );
}
