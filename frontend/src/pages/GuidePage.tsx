import { Link } from "react-router-dom";

import { useAuth } from "../auth";
import { PipelineDemo } from "../components/guide/PipelineDemo";
import { ArrowIcon, ClockIcon, GlobeIcon, KeypadIcon, MicIcon, PhoneIcon, ShieldIcon, SpeakerIcon, UsersIcon } from "../components/Icons";
import { Reveal } from "../components/warm/Reveal";
import { WarmShell } from "../components/warm/WarmShell";

const STEPS = [
  { icon: PhoneIcon, title: "Calls by number", body: "Verify your number by SMS in Settings when available. Friends can also call you by username.", to: "/settings", cta: "Open Settings", tint: "bg-butter" },
  { icon: GlobeIcon, title: "Pick your languages", body: "Choose the language you speak and the language you want to hear. They can be different.", to: "/dial", cta: "Choose on Dial", tint: "bg-mist" },
  { icon: KeypadIcon, title: "Dial a name or number", body: "Type a username or mobile number, or tap someone from Contacts. Import your phone contacts to find friends already here.", to: "/dial?tab=contacts", cta: "Open Contacts", tint: "bg-blush" },
  { icon: MicIcon, title: "Talk, then pause", body: "Say one sentence, pause for a breath, and the translation plays for them. Keep each sentence short.", to: "/dial", cta: "Make a call", tint: "bg-saffron" },
];

const TIPS = [
  { icon: ClockIcon, title: "Pause after each sentence", body: "Translation starts when you stop talking. A short pause sends it sooner." },
  { icon: SpeakerIcon, title: "Use earphones", body: "No echo, so the app never mistakes the translated voice for you speaking." },
  { icon: MicIcon, title: "Stay close to the mic", body: "A quiet spot and a close microphone give the most accurate words." },
  { icon: GlobeIcon, title: "Turn the original voice down", body: "In Settings, set the original voice to Off so you hear only the translation." },
  { icon: UsersIcon, title: "One person at a time", body: "Wait for the translation to finish before you answer, like a walkie-talkie." },
  { icon: ShieldIcon, title: "Check the delay badge", body: "In a call, the panel shows how long each sentence took and where the time went." },
];

const FAQ = [
  { q: "Why is there a short delay?", a: "Each sentence is heard, written down, translated and then spoken. That takes a moment, and a good internet connection makes it quicker." },
  { q: "Do I hear the other person's own voice too?", a: "Only quietly, and only if you leave the original voice volume above zero. Set it to Off in Settings to hear just the translation." },
  { q: "Can I call a normal phone number?", a: "Calling any Indian mobile or landline needs a phone line to be connected by your admin. Calls between Asta Talk users work today." },
  { q: "Is my call recorded?", a: "Only when every person on the call chooses to record it. Otherwise nothing is kept." },
];

/** Public explainer: what happens to a sentence, how to make a first call, and how to get the fastest, clearest translation. */
export function GuidePage() {
  const { user } = useAuth();
  const start = user ? "/dial" : "/login?next=/dial";

  return (
    <WarmShell nav={false}>
      <section className="mx-auto max-w-5xl px-4 pt-10 pb-8 sm:px-6 lg:pt-14">
        <p className="wm-eyebrow text-chilli-text">How Asta Talk works</p>
        <h1 className="wm-display mt-3 text-[clamp(2.4rem,6.5vw,4.6rem)]">Talk in yours. They hear theirs.</h1>
        <p className="mt-4 max-w-2xl text-[1.1rem] leading-relaxed">
          You speak in your own language. Asta Talk listens, translates and says it aloud in the other person's language, one sentence at a time.
        </p>
        <div className="mt-8">
          <PipelineDemo />
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6" aria-labelledby="first-call">
        <Reveal>
          <h2 id="first-call" className="wm-display text-[clamp(1.9rem,4.5vw,3rem)]">Your first call in four steps</h2>
        </Reveal>
        <ol className="mt-8 grid gap-6 sm:grid-cols-2">
          {STEPS.map(({ icon: Icon, title, body, to, cta, tint }, i) => (
            <li key={title}>
              <Reveal delay={i * 90}>
                <div className={`wm-card relative h-full p-6 ${tint}`}>
                  <span className="wm-display absolute -top-6 -left-2 text-[4rem] text-chilli [-webkit-text-stroke:2.5px_var(--color-chai)]" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="mt-4 grid h-12 w-12 place-items-center rounded-2xl border-[2.5px] border-chai bg-jasmine shadow-[3px_3px_0_var(--color-chai)]">
                    <Icon width={24} height={24} aria-hidden="true" />
                  </span>
                  <h3 className="wm-title mt-4 text-[1.4rem]">{title}</h3>
                  <p className="mt-1.5 leading-relaxed">{body}</p>
                  <Link to={user ? to : `/login?next=${encodeURIComponent(to)}`} className="mt-4 inline-flex items-center gap-1.5 font-bold underline decoration-2 underline-offset-4 decoration-chilli">
                    {cta} <ArrowIcon width={16} height={16} aria-hidden="true" />
                  </Link>
                </div>
              </Reveal>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6" aria-labelledby="tips">
        <Reveal>
          <h2 id="tips" className="wm-display text-[clamp(1.9rem,4.5vw,3rem)]">Faster, clearer translation</h2>
        </Reveal>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {TIPS.map(({ icon: Icon, title, body }, i) => (
            <li key={title}>
              <Reveal delay={i * 60}>
                <div className="wm-card h-full p-5">
                  <Icon width={24} height={24} aria-hidden="true" className="text-chilli" />
                  <h3 className="wm-title mt-3 text-[1.2rem]">{title}</h3>
                  <p className="mt-1 text-[0.95rem] leading-relaxed text-muted">{body}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      </section>

      <section className="mx-auto max-w-3xl px-4 py-10 sm:px-6" aria-labelledby="faq">
        <h2 id="faq" className="wm-display text-[clamp(1.9rem,4.5vw,3rem)]">Questions</h2>
        <div className="mt-6 space-y-3">
          {FAQ.map(({ q, a }) => (
            <details key={q} className="wm-card group p-4 [&_summary::-webkit-details-marker]:hidden">
              <summary className="flex cursor-pointer items-center justify-between gap-3 font-bold">
                {q}
                <span aria-hidden="true" className="text-xl transition group-open:rotate-45">+</span>
              </summary>
              <p className="mt-2 leading-relaxed text-muted">{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 pt-6 pb-20 text-center sm:px-6">
        <Link to={start} className="wm-btn">
          {user ? "Make a call" : "Sign up and make a call"} <ArrowIcon width={18} height={18} aria-hidden="true" />
        </Link>
      </section>
    </WarmShell>
  );
}
