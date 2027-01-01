import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { api } from "../api";
import { WarmShell } from "../components/warm/WarmShell";
import type { SiteContact } from "../types";

export type LegalDoc = "privacy" | "terms" | "refund" | "contact" | "delete-account";

const UPDATED = "1 January 2027";
const H = ({ children }: { children: ReactNode }) => <h2 className="wm-title mt-9 text-[1.5rem]">{children}</h2>;
const List = ({ items }: { items: ReactNode[] }) => <ul className="mt-3 list-disc space-y-2 pl-6">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>;
const A = ({ to, children }: { to: string; children: ReactNode }) => <Link to={to} className="font-semibold text-neel underline underline-offset-4">{children}</Link>;

const Privacy = () => (
  <>
    <p>This page says what Asta Talk keeps about you, why, who else handles it, and how to remove it.</p>
    <H>What we keep</H>
    <List items={[
      "Your account: username, email, name shown on calls, and your mobile number if you add one.",
      "Your settings and contacts, and a record of your calls: who, when and how long.",
      "Saved calls: the audio and text of a call only when everyone on it agrees to save it.",
      "Meetings you record, upload or translate live: their audio, text, translations and notes.",
      "Payments: plan, amount, date and Razorpay's reference. We never see or keep your card or UPI details.",
      "Use counts, such as minutes and letters translated, to apply plan limits and control cost.",
    ]} />
    <p className="mt-3">Speech and text in Translate, Face to face and shop counters is translated and then dropped. Only the counts are kept. When you find friends, the phone numbers from your contacts are compared and the ones that do not match are not kept.</p>
    <H>Who handles your data for us</H>
    <p className="mt-3">To do its work, Asta Talk sends only what each job needs to these services. Which ones are used depends on the features switched on.</p>
    <List items={[
      "Sarvam AI: speech, translation and voice.",
      "LiveKit: carries the sound and video of calls.",
      "Google Gemini, Groq or Anthropic: meeting text and notes, the assistant, and photo translation.",
      "Razorpay: payments.",
      "Twilio: text messages that check a mobile number. Our mail provider: emailed codes.",
      "A phone company, when you call or receive ordinary phone numbers, and Expo with Google or Apple for call notifications.",
    ]} />
    <p className="mt-3">Each one handles data under its own terms, and some are outside India. We do not sell your data or show advertisements.</p>
    <H>How long we keep it</H>
    <p className="mt-3">Until you delete it. You can delete a meeting at any time, and its audio goes with it. You can <A to="/delete-account">delete your whole account</A>. Backup copies may hold deleted data until newer backups replace them.</p>
    <H>Your choices</H>
    <p className="mt-3">You can see and correct your details in Settings, say no to saving a call, and remove your mobile number. To ask for a copy of your data, withdraw consent or complain, use <A to="/contact">Contact</A>.</p>
    <H>Children</H>
    <p className="mt-3">Asta Talk is for people aged 18 or over. A younger person may use it only with a parent or guardian's consent.</p>
  </>
);

const Terms = () => (
  <>
    <p>By creating an account or using Asta Talk you agree to these terms.</p>
    <H>The service</H>
    <p className="mt-3">Asta Talk translates speech and text by computer. Translations can be wrong, late or missing. Do not rely on them alone for medical, legal, financial or emergency matters. Asta Talk cannot call emergency numbers.</p>
    <H>Your account</H>
    <List items={["Give correct details and keep your password to yourself.", "You are responsible for what is done with your account.", "You may delete your account at any time."]} />
    <H>Using it fairly</H>
    <List items={[
      "Save or record people only with their consent.",
      "Do not use it to harass, cheat or threaten anyone, or for anything unlawful.",
      "Do not try to break the service, get round its limits or reach other people's data.",
    ]} />
    <p className="mt-3">We may pause or close an account that breaks these rules.</p>
    <H>Plans and payment</H>
    <p className="mt-3">A personal plan is one payment for 30 days. It is not charged again by itself. Business counter plans are monthly subscriptions and renew until cancelled. Prices and limits are shown before you pay. See <A to="/refund">Refunds and cancellation</A>.</p>
    <H>Our responsibility</H>
    <p className="mt-3">We work to keep the service running but cannot promise it will never stop or make mistakes. As far as the law allows, we are not responsible for losses caused by a wrong translation or an interruption. Nothing here takes away rights the law gives you.</p>
    <H>Changes and law</H>
    <p className="mt-3">We may update these terms and will change the date above. Indian law applies.</p>
  </>
);

const Refund = () => (
  <>
    <H>Personal plans</H>
    <p className="mt-3">One payment gives 30 days. There is nothing to cancel, because it is not charged again. When the days end you return to the free plan.</p>
    <H>When we refund</H>
    <List items={["You were charged twice for the same thing.", "You paid but your plan did not start.", "A fault on our side kept you from using the plan for much of its time."]} />
    <p className="mt-3">Days that have already started are not refunded for a change of mind.</p>
    <H>How to ask</H>
    <p className="mt-3">Write to us through <A to="/contact">Contact</A> with your username and the Razorpay payment ID. An approved refund goes back to the way you paid. Your bank decides how many days it takes to show.</p>
    <H>Business counter plans</H>
    <p className="mt-3">These renew each month. Ask us through Contact before the next payment date to cancel. Your counters keep working until the month you paid for ends.</p>
    <H>Delivery</H>
    <p className="mt-3">Asta Talk is a digital service and nothing is posted to you. A plan starts as soon as Razorpay confirms the payment.</p>
  </>
);

const DeleteAccount = () => (
  <>
    <p>You can delete your Asta Talk account yourself, on the website or in the mobile app.</p>
    <List items={["Sign in and open Settings.", "Choose Security, then Delete account.", "Enter your password and confirm."]} />
    <p className="mt-5"><Link to="/settings#security" className="wm-btn">Open Settings</Link></p>
    <H>What is removed</H>
    <p className="mt-3">Your profile, email, mobile number, contacts, settings, meetings with their audio and notes, your own copy of saved calls, and your business with its counters. It happens at once and cannot be undone. Days left on a paid plan are lost.</p>
    <H>What stays</H>
    <List items={["Payment records, without your name, because accounts must be kept.", "The other person's own record of calls you had together.", "Backup copies, until newer backups replace them."]} />
    <p className="mt-3">Cannot sign in? Use <A to="/contact">Contact</A>.</p>
  </>
);

function Contact({ site }: { site: SiteContact | null | undefined }) {
  const rows = site ? [
    site.business_name && ["Business", site.business_name],
    site.email && ["Email", <a className="text-neel underline underline-offset-4" href={`mailto:${site.email}`}>{site.email}</a>],
    site.phone && ["Phone", <a className="text-neel underline underline-offset-4" href={`tel:${site.phone.replace(/[^+\d]/g, "")}`}>{site.phone}</a>],
    site.address && ["Address", <span className="whitespace-pre-line">{site.address}</span>],
  ].filter(Boolean) as [string, ReactNode][] : [];
  return (
    <>
      <p>For help, refunds, privacy requests or complaints:</p>
      {rows.length > 0 ? (
        <dl className="wm-card mt-6 grid gap-5 bg-butter p-6">
          {rows.map(([label, value]) => <div key={label}><dt className="text-sm font-semibold text-muted">{label}</dt><dd className="text-[1.1rem] font-semibold">{value}</dd></div>)}
        </dl>
      ) : (
        <p role="status" className="mt-6 font-semibold">{site === undefined ? "Loading…" : site === null ? "The contact details could not be loaded. Please try again." : "Contact details have not been added yet."}</p>
      )}
    </>
  );
}

const TITLES: Record<LegalDoc, string> = {
  privacy: "Privacy policy",
  terms: "Terms of use",
  refund: "Refunds and cancellation",
  contact: "Contact us",
  "delete-account": "Delete your account",
};

/** Public policy pages. Who runs the site comes from Admin → Contact details. */
export function LegalPage({ doc }: { doc: LegalDoc }) {
  const [site, setSite] = useState<SiteContact | null>();
  useEffect(() => {
    api.siteContact().then(setSite).catch(() => setSite(null));
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0); // newer browsers return a promise here, which an effect must not return
  }, [doc]);

  return (
    <WarmShell nav={false}>
      <article className="mx-auto max-w-3xl px-4 pt-10 pb-16 text-[1.05rem] leading-relaxed sm:px-6 lg:pt-14">
        <h1 className="wm-display text-[clamp(2.2rem,6vw,3.8rem)]">{TITLES[doc]}</h1>
        {doc !== "contact" && <p className="mt-3 mb-6 text-sm text-muted">{site?.business_name ? `Asta Talk is run by ${site.business_name}. ` : ""}Updated {UPDATED}.</p>}
        {doc === "contact" && <div className="h-5" />}
        {doc === "privacy" && <Privacy />}
        {doc === "terms" && <Terms />}
        {doc === "refund" && <Refund />}
        {doc === "delete-account" && <DeleteAccount />}
        {doc === "contact" && <Contact site={site} />}
      </article>
    </WarmShell>
  );
}
