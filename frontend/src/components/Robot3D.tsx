import { useEffect, useRef, useState } from "react";

import { Companion } from "./Companion";

export type RobotMood = "idle" | "listening" | "thinking" | "talking" | "happy";
const FLAT = { idle: undefined, happy: undefined, thinking: "busy", listening: "listening", talking: "speaking" };

/**
 * The same 3D robot as in the mobile app, drawn by scene.html in a frame. Decorative: the page says everything in text.
 * The flat robot shows while it loads and stays where the browser cannot draw 3D.
 */
export function Robot3D({ mood, focused }: { mood: RobotMood; focused: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    import("../scene/scene.html?raw").then((m) => { if (active) setHtml(m.default); }).catch(() => undefined);
    function hear(e: MessageEvent) {
      if (!frame.current || e.source !== frame.current.contentWindow || typeof e.data !== "string") return;
      setReady((JSON.parse(e.data) as { type: string }).type === "ready");
    }
    window.addEventListener("message", hear);
    return () => {
      active = false;
      window.removeEventListener("message", hear);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const send = () => (frame.current?.contentWindow as { asta?: { set: (s: object) => void } } | null)?.asta?.set({ kind: "robot", state: mood, reduced: still.matches });
    send();
    still.addEventListener("change", send);
    return () => still.removeEventListener("change", send);
  }, [ready, mood]);

  return (
    <div className="asta-3d" data-ready={ready} aria-hidden="true">
      {!ready && <Companion focused={focused} busy={false} mood={FLAT[mood]} />}
      {html && <iframe ref={frame} srcDoc={html} title="" tabIndex={-1} />}
    </div>
  );
}
