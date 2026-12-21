import { useEffect, useState } from "react";

import { STAGES } from "../../lib/pipeline";
import { useReducedMotion } from "../warm/hooks";
import { GlobeIcon, MicIcon, PencilIcon, SpeakerIcon } from "../Icons";

const ICONS = [MicIcon, PencilIcon, GlobeIcon, SpeakerIcon];
const TINTS = ["bg-butter", "bg-mist", "bg-blush", "bg-saffron"];

/** Sample sentences that rotate in the demo. Illustrative only. */
const SAMPLES = [
  { from: "தமிழ்", said: "வணக்கம், எப்படி இருக்கீங்க?", to: "हिन्दी", heard: "नमस्ते, आप कैसे हैं?", sayFont: "wm-tamil", hearFont: "wm-deva" },
  { from: "हिन्दी", said: "मुझे कल सुबह मिलना है।", to: "தமிழ்", heard: "நாளை காலை நான் சந்திக்க வேண்டும்.", sayFont: "wm-deva", hearFont: "wm-tamil" },
  { from: "English", said: "Please send me the bill.", to: "தமிழ்", heard: "தயவுசெய்து பில்லை அனுப்புங்கள்.", sayFont: "", hearFont: "wm-tamil" },
];
const STEP_MS = 1300;

/** A looping picture of what happens to one sentence: listen, write down, translate, speak. */
export function PipelineDemo() {
  const reduced = useReducedMotion();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (reduced) return;
    const id = window.setInterval(() => setTick((t) => t + 1), STEP_MS);
    return () => window.clearInterval(id);
  }, [reduced]);

  const cycle = STAGES.length + 1; // one beat at the end to let the translated sentence land
  const sample = SAMPLES[Math.floor(tick / cycle) % SAMPLES.length];
  const stage = reduced ? STAGES.length - 1 : tick % cycle; // 0..3 = a stage is active, 4 = all done
  const heard = reduced || stage >= 3;

  return (
    <figure className="wm-card relative overflow-hidden bg-jasmine p-5 sm:p-7" aria-label="Animated example of one sentence being translated">
      <div className="grid gap-5 md:grid-cols-[1fr_auto_1fr] md:items-center">
        <div className="space-y-2">
          <span className="wm-sticker !bg-butter">
            <MicIcon width={16} height={16} aria-hidden="true" /> You say · {sample.from}
          </span>
          <p className={`wm-bubble min-h-[4.5rem] text-[1.15rem] font-semibold ${sample.sayFont}`} data-on={reduced || stage >= 0 ? "" : undefined}>
            {sample.said}
          </p>
        </div>

        <ol className="flex items-center justify-center gap-2 md:flex-col md:gap-3" aria-label="Steps">
          {STAGES.map((s, i) => {
            const Icon = ICONS[i];
            const on = reduced || stage === i;
            const done = !reduced && stage > i;
            return (
              <li key={s.key} className="flex items-center gap-2 md:flex-col md:gap-1" aria-current={on && !reduced ? "step" : undefined}>
                <span
                  className={`grid h-12 w-12 place-items-center rounded-2xl border-[2.5px] border-chai transition-all duration-300 ${on || done ? TINTS[i] : "bg-paper-2 opacity-55"} ${
                    on && !reduced ? "-translate-y-1 shadow-[4px_4px_0_var(--color-chai)]" : "shadow-[2px_2px_0_var(--color-chai)]"
                  }`}
                >
                  <Icon width={22} height={22} aria-hidden="true" />
                </span>
                <span className={`hidden text-[0.78rem] font-bold md:block ${on || done ? "" : "text-muted"}`}>{s.label}</span>
              </li>
            );
          })}
        </ol>

        <div className="space-y-2">
          <span className="wm-sticker !bg-mist">
            <SpeakerIcon width={16} height={16} aria-hidden="true" /> They hear · {sample.to}
          </span>
          <p className={`wm-bubble min-h-[4.5rem] text-[1.15rem] font-semibold ${sample.hearFont}`} data-on={heard ? "" : undefined}>
            {heard ? sample.heard : <span className="text-muted">…</span>}
          </p>
        </div>
      </div>
      <figcaption className="mt-4 text-center text-[0.85rem] text-muted">
        {reduced ? "Each sentence goes through these four steps." : `Now: ${stage < STAGES.length ? STAGES[stage].hint : "They hear it in their own language"}`} · Example sentences, timings vary.
      </figcaption>
    </figure>
  );
}
