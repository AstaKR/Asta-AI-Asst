import { useEffect, useState } from "react";

import { ApiError, adminApi } from "../../api";
import type { SpeechEngine } from "../../types";

const ENGINES: Record<string, { title: string; cost: string; about: string; missing: string }> = {
  sarvam: {
    title: "Sarvam",
    cost: "Paid, about ₹30 per hour of speech",
    about: "Runs in Sarvam's cloud. English words inside Tamil or Hindi are written in English letters.",
    missing: "Add the Sarvam key below first.",
  },
  tinyasr: {
    title: "TinyASR",
    cost: "Free",
    about: "Runs on this server, so the recording is not sent to Sarvam. Tamil, Hindi and English.",
    missing: "Not installed on this server yet: run manage.py fetch_tinyasr.",
  },
};

/** Admin: pick the one engine that turns speech into text. */
export function SpeechEngineCard({ onError, onSaved }: { onError: (m: string) => void; onSaved: () => void }) {
  const [data, setData] = useState<SpeechEngine | null>(null);
  const [saving, setSaving] = useState("");

  useEffect(() => {
    adminApi.speechEngine().then(setData).catch(() => undefined); // an older server has no choice to show
  }, []);

  async function pick(name: string) {
    if (!data || name === data.engine) return;
    setSaving(name);
    onError("");
    try {
      setData(await adminApi.setSpeechEngine(name));
      onSaved();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Could not change the engine");
    } finally {
      setSaving("");
    }
  }

  if (!data) return null;
  return (
    <fieldset className="card mb-6 p-5">
      <legend className="sr-only">Speech to text engine</legend>
      <h2 className="font-semibold text-ink">Speech to text</h2>
      <p className="mt-1 text-sm text-muted">
        Used in Translate, Face to face, dictation and shop counters. Only the chosen one runs. Calls stay on Sarvam and meetings keep their own engine. Translation and voice always use Sarvam.
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {data.options.map(({ name, ready }) => {
          const e = ENGINES[name] ?? { title: name, cost: "", about: "", missing: "Not ready." };
          const on = name === data.engine;
          return (
            <label key={name} className={`flex gap-3 rounded-2xl border p-4 ${on ? "border-brand bg-brand-soft" : "border-line"} ${ready ? "cursor-pointer" : ""}`}>
              <input type="radio" name="speech-engine" className="mt-1 size-4 shrink-0 accent-brand" checked={on} disabled={!ready || Boolean(saving)} onChange={() => void pick(name)} />
              <span>
                <span className="block font-semibold text-ink">
                  {e.title} {saving === name && <span className="text-sm font-normal text-muted">Saving…</span>}
                </span>
                <span className="block text-sm text-ink">{e.cost}</span>
                <span className="mt-1 block text-xs text-muted">{e.about}</span>
                {!ready && <span className="mt-1 block text-xs text-warn">{e.missing}</span>}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
