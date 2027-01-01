import { useEffect, useState } from "react";

import { ApiError, adminApi } from "../../api";
import type { SpeechEngine } from "../../types";

const ENGINES: Record<string, { title: string; cost: string; about: string; missing: string }> = {
  sarvam: {
    title: "Sarvam",
    cost: "Paid, about ₹30 per hour of speech",
    about: "Runs in Sarvam's cloud. English and 22 Indian languages. English words inside Tamil or Hindi are written in English letters.",
    missing: "Add the Sarvam key below first.",
  },
  tinyasr: {
    title: "TinyASR",
    cost: "Free",
    about: "Runs on this server for English and 12 Indian languages. Sarvam (paid) steps in when TinyASR does not know the language, is busy or fails; the recording is then sent to Sarvam.",
    missing: "Not installed on this server yet: run manage.py fetch_tinyasr. Until then Sarvam does the work.",
  },
};

/** Admin: pick the engine that turns speech into text. */
export function SpeechEngineCard({ onError, onSaved }: { onError: (m: string) => void; onSaved: () => void }) {
  const [data, setData] = useState<SpeechEngine | null>(null);
  const [saving, setSaving] = useState("");

  useEffect(() => {
    adminApi.speechEngine().then(setData).catch(() => undefined); // an older server has no choice to show
  }, []);

  async function pick(name: string, calls: boolean) {
    setSaving(`${calls}${name}`);
    onError("");
    try {
      setData(await adminApi.setSpeechEngine(name, calls));
      onSaved();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Could not change the engine");
    } finally {
      setSaving("");
    }
  }

  if (!data) return null;
  return (
    <section className="card mb-6 p-5">
      <h2 className="font-semibold text-ink">Speech to text</h2>
      <p className="mt-1 text-sm text-muted">Choose what is tried first. Translation and voice always use Sarvam, and meetings keep their own engine.</p>
      {choices("Translate, Face to face, dictation and shop counters", data.engine, false)}
      {data.calls && choices("Calls", data.calls, true, "Applies from the next call. With TinyASR, subtitles appear when a sentence is finished, not while someone is speaking.")}
    </section>
  );

  function choices(title: string, chosen: string, calls: boolean, note = "") {
    if (!data) return null;
    return (
    <fieldset className="mt-5">
      <legend className="text-sm font-semibold text-ink">{title}</legend>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        {data.options.map(({ name, ready }) => {
          const e = ENGINES[name] ?? { title: name, cost: "", about: "", missing: "Not ready." };
          const on = name === chosen;
          return (
            <label key={name} className={`flex gap-3 rounded-2xl border p-4 ${on ? "border-brand bg-brand-soft" : "border-line"} ${ready ? "cursor-pointer" : ""}`}>
              <input type="radio" name={calls ? "call-speech-engine" : "speech-engine"} className="mt-1 size-4 shrink-0 accent-brand" checked={on} disabled={!ready || Boolean(saving)} onChange={() => void pick(name, calls)} />
              <span>
                <span className="block font-semibold text-ink">
                  {e.title} {saving === `${calls}${name}` && <span className="text-sm font-normal text-muted">Saving…</span>}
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
}
