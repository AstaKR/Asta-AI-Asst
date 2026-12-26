import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { ApiError, directApi } from "../api";
import { useAuth } from "../auth";
import { NATIVE_NAMES } from "../lib/languages";
import type { DirectCall } from "../types";
import { avatarColor, initialOf } from "../lib/smartDial";
import { CameraIcon, PhoneIcon, PhoneOffIcon } from "./Icons";

const POLL_MS = 3000;

/** Short two-tone ring while a call is waiting (only after the page was interacted with; browsers block it before). */
function useRing(active: boolean) {
  useEffect(() => {
    if (!active || typeof AudioContext === "undefined") return;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
    } catch {
      return;
    }
    const ring = () => {
      if (!ctx || ctx.state !== "running") return;
      [0, 0.4].forEach((delay) => {
        const osc = ctx!.createOscillator();
        const gain = ctx!.createGain();
        osc.frequency.value = 440 + delay * 100;
        gain.gain.value = 0.08;
        osc.connect(gain).connect(ctx!.destination);
        osc.start(ctx!.currentTime + delay);
        osc.stop(ctx!.currentTime + delay + 0.3);
      });
    };
    ring();
    const id = setInterval(ring, 2500);
    return () => {
      clearInterval(id);
      void ctx?.close();
    };
  }, [active]);
}

/** App-to-app calls ringing for me. Shown on every signed-in page while the site is open. */
export function IncomingCall() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [ringing, setRinging] = useState<DirectCall[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"answer" | "decline" | null>(null);
  const revision = useRef(0);
  const title = useRef(document.title);

  useEffect(() => {
    if (!user?.id || pending) return;
    let controller: AbortController | undefined;
    let checking = false;
    const tick = async () => {
      if (checking) return;
      checking = true;
      controller = new AbortController();
      const request = ++revision.current;
      const timeout = window.setTimeout(() => controller?.abort(), 10000);
      try {
        const incoming = await directApi.incoming(controller.signal);
        if (request === revision.current) setRinging(current => !current.length && !incoming.length ? current : incoming);
      } catch {
        // The next poll retries a transient network failure.
      } finally {
        window.clearTimeout(timeout);
        checking = false;
      }
    };
    void tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      revision.current++;
      controller?.abort();
      clearInterval(id);
    };
  }, [user?.id, pending]);

  const call = ringing[0];
  useRing(Boolean(call) && !pending);
  useEffect(() => setError(""), [call?.id]);
  useEffect(() => {
    const original = title.current;
    if (call) document.title = `📞 ${call.other_name} is calling`;
    return () => {
      document.title = original;
    };
  }, [call]);

  if (!call) return null;

  async function answer() {
    revision.current++;
    setPending("answer");
    setError("");
    try {
      await directApi.answer(call.id, {
        spoken_language: user?.preferences.spoken_language,
        listen_language: user?.preferences.listen_language,
      });
      setRinging([]);
      navigate(`/call/${call.room_code}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not answer");
    } finally {
      setPending(null);
    }
  }

  async function decline() {
    revision.current++;
    setPending("decline");
    setError("");
    try {
      await directApi.decline(call.id);
      setRinging(r => r.filter(c => c.id !== call.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not decline. Try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4" role="alertdialog" aria-label="Incoming call">
      <div className="call-alert">
        <span aria-hidden="true" className={`caller ${avatarColor(call.other_username)}`}>{initialOf(call.other_name || call.other_username)}</span>
        <p className="eyebrow text-accent">Incoming {call.video ? "video" : "voice"} call</p>
        <p className="mt-1 text-2xl max-w-full font-semibold text-ink">{call.other_name}</p>
        <p className="max-w-full text-sm text-muted">
          @{call.other_username}
          {call.other_language ? ` · speaks ${NATIVE_NAMES[call.other_language] ?? call.other_language}` : ""}
        </p>
        {error && <p className="mt-2 text-sm text-danger">{error}</p>}
        <div className="mt-5 flex w-full gap-3">
          <button disabled={Boolean(pending)} onClick={() => void decline()}>
            <PhoneOffIcon width={18} height={18} /> {pending === "decline" ? "Declining…" : "Decline"}
          </button>
          <button disabled={Boolean(pending)} onClick={() => void answer()}>
            {call.video ? <CameraIcon width={18} height={18} /> : <PhoneIcon width={18} height={18} />} {pending === "answer" ? "Connecting…" : "Answer"}
          </button>
        </div>
      </div>
    </div>
  );
}
