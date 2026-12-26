import type { RobotCall, RobotReply, RobotScreen } from "../types";

/** What a page receives in its navigation state when the robot opened it. */
export type RobotRequest =
  | { kind: "call"; call: RobotCall; error?: string }
  | { kind: "translate"; text: string; source: string; target: string };

/** Pages on the website. The other screens exist only in the mobile app. */
const PAGES: Partial<Record<RobotScreen, string>> = {
  home: "/start",
  dial: "/dial",
  contacts: "/dial?tab=contacts",
  translate: "/translate",
  face: "/face",
  meetings: "/meetings",
  new_meeting: "/meetings/new",
  settings: "/settings",
  how_it_works: "/how-it-works",
};

const APP_ONLY: Record<string, string> = {
  en: "That is only in the mobile app.",
  ta: "அது mobile app-ல மட்டும் தான் இருக்கு.",
  hi: "यह सिर्फ़ mobile app में है।",
};

export interface RobotStep {
  say: string;
  /** Place this call now, without another click. */
  dial?: RobotCall;
  choices?: RobotCall[];
  autoCall?: boolean;
  go?: { to: string; robot?: RobotRequest };
}

/** Turns the server's answer into what the website does. */
export function robotStep(reply: RobotReply, language: string): RobotStep {
  const say = reply.say;
  switch (reply.action) {
    case "call":
      return reply.auto_call ? { say, dial: reply.call } : { say, go: { to: "/dial", robot: { kind: "call", call: reply.call } } };
    case "choose":
      return { say, choices: reply.choices, autoCall: reply.auto_call };
    case "translate":
      return { say, go: { to: "/translate", robot: { kind: "translate", text: reply.text, source: reply.source_language, target: reply.target_language } } };
    case "open": {
      const to = PAGES[reply.screen];
      if (!to) return { say: APP_ONLY[language] ?? APP_ONLY.en };
      return to === "/start" ? { say } : { say, go: { to } };
    }
    default:
      return { say };
  }
}
