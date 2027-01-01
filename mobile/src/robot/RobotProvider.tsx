import { ASSISTANT_LANGUAGES } from "../lib/languages";
import { router, usePathname, type Href } from "expo-router";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { ApiError, assistantApi, directApi, quickSpeakApi } from "../api";
import { useAuth } from "../auth";
import { useQuickTranslate } from "../hooks/useQuickTranslate";
import type { RobotMood } from "../scene/Scene3D";
import type { ChatMessage, RobotCall, RobotReply, RobotScreen } from "../types";
import type { GuideTarget } from "./guide";

const MEMORY = 6; // earlier messages sent along, so "and in Hindi?" makes sense
const MAX_SPEAK_CHARS = 1000;

const SCREENS: Record<RobotScreen, string> = {
  home: "/home",
  dial: "/dial",
  contacts: "/dial",
  translate: "/translate",
  face: "/face",
  photo: "/photo",
  meetings: "/meetings",
  new_meeting: "/meetings/new",
  settings: "/settings",
  forwarding: "/forwarding",
  how_it_works: "/how-it-works",
};

/** Opens a screen with a request it acts on once; `id` makes the same request count again when repeated. */
let requests = 0;
const openWith = (pathname: string, request: object) =>
  router.navigate({ pathname, params: { request: JSON.stringify({ ...request, id: ++requests }) } } as unknown as Href);

interface RobotValue {
  mood: RobotMood;
  heard: string;
  said: string;
  choices: RobotCall[];
  error: string;
  /** What the robot should fly to; `n` changes each time. */
  target: { id: GuideTarget; n: number } | null;
  /** First tap listens, the next tap sends. */
  tapMic: () => void;
  ask: (text: string) => void;
  choose: (call: RobotCall) => void;
  clear: () => void;
  /** Stops listening without sending. */
  discard: () => void;
}

const RobotContext = createContext<RobotValue | null>(null);

/** The robot's brain: hears or reads a request, asks the server what it means, and does it. */
export function RobotProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const path = usePathname();
  const voice = useQuickTranslate();
  const { start, stop, play, cancel, discard } = voice;
  const mine = user?.preferences.spoken_language.split("-")[0];
  const language = ASSISTANT_LANGUAGES.find((l) => l.code === mine)?.code ?? "en";

  const [heard, setHeard] = useState("");
  const [said, setSaid] = useState("");
  const [choices, setChoices] = useState<RobotCall[]>([]);
  const [autoCall, setAutoCall] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [happy, setHappy] = useState(false);
  const [error, setError] = useState("");
  const [target, setTarget] = useState<RobotValue["target"]>(null);
  const memory = useRef<ChatMessage[]>([]);
  const working = useRef(false);
  // Goes up when a call screen opens or someone signs out: a late answer must not act or speak after that.
  const session = useRef(0);

  const clear = useCallback(() => {
    setHeard("");
    setSaid("");
    setChoices([]);
    setError("");
  }, []);

  // A call needs the microphone and the speaker.
  const quiet = path.startsWith("/call/") || !user;
  useEffect(() => {
    if (!quiet) return;
    session.current++;
    if (!user) memory.current = [];
    void cancel();
  }, [quiet, user, cancel]);

  useEffect(() => {
    if (!happy) return;
    const id = setTimeout(() => setHappy(false), 1800);
    return () => clearTimeout(id);
  }, [happy]);

  const speak = useCallback(
    (text: string) => {
      const mine = session.current;
      quickSpeakApi
        .speak({ text: text.slice(0, MAX_SPEAK_CHARS), language })
        .then((v) => {
          if (mine === session.current) return play(v);
        })
        .catch(() => undefined); // the words are on screen
    },
    [language, play],
  );

  const placeOrFill = useCallback(async (call: RobotCall, auto: boolean) => {
    if (auto) {
      try {
        const res = await directApi.call({ to: call.to, spoken_language: call.spoken_language, listen_language: call.listen_language, voice: call.contact?.voice, video: call.video });
        router.push(`/call/${res.room_code}`);
        return;
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Could not place the call");
      }
    }
    openWith("/dial", { call });
    setTarget((t) => ({ id: "dial-call", n: (t?.n ?? 0) + 1 }));
  }, []);

  const perform = useCallback(
    async (r: RobotReply) => {
      setHappy(r.action !== "choose");
      if (r.action === "translate") {
        // The Translate screen speaks the result itself.
        return openWith("/translate", { text: r.text, source: r.source_language, target: r.target_language });
      }
      if (r.action === "call") {
        if (!r.auto_call) speak(r.say);
        return placeOrFill(r.call, r.auto_call);
      }
      speak(r.say);
      if (r.action === "choose") {
        setChoices(r.choices);
        setAutoCall(r.auto_call);
      } else if (r.action === "open") {
        if (r.screen === "contacts") openWith("/dial", { tab: "contacts" });
        else router.navigate(SCREENS[r.screen] as Href);
      }
    },
    [placeOrFill, speak],
  );

  const ask = useCallback(
    async (text: string) => {
      const content = text.trim();
      if (!content || working.current) return;
      working.current = true;
      const mine = session.current;
      clear();
      setHeard(content);
      setThinking(true);
      try {
        const messages: ChatMessage[] = [...memory.current, { role: "user", content }];
        const reply = await assistantApi.command(messages, language);
        if (mine !== session.current) return;
        memory.current = [...messages, { role: "assistant" as const, content: reply.say || "OK" }].slice(-MEMORY);
        setSaid(reply.say);
        await perform(reply);
      } catch (err) {
        if (mine !== session.current) return;
        setError(err instanceof ApiError ? (err.status === 404 ? "The server needs an update before the robot can help." : err.message) : "Something went wrong. Please try again.");
      } finally {
        working.current = false;
        setThinking(false);
      }
    },
    [clear, language, perform],
  );

  const finish = useCallback(async () => {
    const mine = session.current;
    const r = await stop({ source_language: "auto", target_language: language, speak: false, transcribe_only: true });
    if (r?.original && mine === session.current) await ask(r.original);
  }, [stop, language, ask]);

  const tapMic = useCallback(() => {
    if (voice.recording) void finish();
    else {
      clear();
      void start("robot", () => void finish());
    }
  }, [voice.recording, finish, start, clear]);

  const choose = useCallback(
    (call: RobotCall) => {
      setChoices([]);
      void placeOrFill(call, autoCall);
    },
    [placeOrFill, autoCall],
  );

  const mood: RobotMood = voice.recording ? "listening" : voice.busy || thinking ? "thinking" : voice.playing ? "talking" : happy ? "happy" : "idle";
  const shownError = error || voice.error;
  const value = useMemo<RobotValue>(
    () => ({ mood, heard, said, choices, error: shownError, target, tapMic, ask: (t) => void ask(t), choose, clear, discard: () => void discard() }),
    [mood, heard, said, choices, shownError, target, tapMic, ask, choose, clear, discard],
  );
  return <RobotContext.Provider value={value}>{children}</RobotContext.Provider>;
}

export function useRobot(): RobotValue {
  const ctx = useContext(RobotContext);
  if (!ctx) throw new Error("useRobot outside RobotProvider");
  return ctx;
}
