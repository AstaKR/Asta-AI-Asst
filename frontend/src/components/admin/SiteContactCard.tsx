import { useEffect, useState } from "react";

import { ApiError, adminApi, api } from "../../api";
import type { SiteContact } from "../../types";

const FIELDS: { key: keyof SiteContact; label: string; max: number; type?: string }[] = [
  { key: "business_name", label: "Business or owner name", max: 120 },
  { key: "email", label: "Support email", max: 254, type: "email" },
  { key: "phone", label: "Support phone", max: 30, type: "tel" },
  { key: "address", label: "Address", max: 300 },
];

/** Admin: who runs the site. Everyone can read these on the Contact page, and Razorpay looks for them. */
export function SiteContactCard({ onError }: { onError: (m: string) => void }) {
  const [data, setData] = useState<SiteContact | null>(null);
  const [state, setState] = useState<"" | "saving" | "saved">("");

  useEffect(() => {
    api.siteContact().then(setData).catch(() => undefined);
  }, []);
  if (!data) return null;

  return (
    <form
      className="card mb-6 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        setState("saving");
        onError("");
        adminApi.setSiteContact(data).then(
          (saved) => { setData(saved); setState("saved"); },
          (err) => { setState(""); onError(err instanceof ApiError ? err.message : "Could not save the contact details"); },
        );
      }}
    >
      <h2 className="font-semibold text-ink">Contact details</h2>
      <p className="mt-1 text-sm text-muted">Shown to everyone on the Contact page. Razorpay checks that page before it approves live payments.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className="label">{f.label}</span>
            <input className="field" type={f.type ?? "text"} maxLength={f.max} value={data[f.key]} onChange={(e) => { setData({ ...data, [f.key]: e.target.value }); setState(""); }} />
          </label>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button className="btn-primary" disabled={state === "saving"}>{state === "saving" ? "Saving…" : "Save contact details"}</button>
        <span role="status" className="text-sm text-muted">{state === "saved" ? "Saved" : ""}</span>
      </div>
    </form>
  );
}
