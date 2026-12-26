import { quickApi } from "../api";

let turn = 0;
let playing: HTMLAudioElement | null = null;

export function hush() {
  turn++;
  playing?.pause();
  playing = null;
  window.removeEventListener("pointerdown", hush, true);
  window.removeEventListener("keydown", hush, true);
}

/** Says a line while the robot opens another page. The next click or key press stops it, so it never talks over a call or a recording. */
export function sayAloud(text: string, language: string) {
  hush();
  const mine = turn;
  window.addEventListener("pointerdown", hush, true);
  window.addEventListener("keydown", hush, true);
  quickApi
    .speak({ text: text.slice(0, 1000), language })
    .then((r) => {
      if (mine !== turn || !r.audio) return;
      playing = new Audio(`data:${r.audio_mime || "audio/wav"};base64,${r.audio}`);
      playing.onended = hush;
      return playing.play();
    })
    .catch(() => undefined); // the page itself shows what was opened
}
