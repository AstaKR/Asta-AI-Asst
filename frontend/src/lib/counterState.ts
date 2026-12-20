/**
 * State of the counter tablet. Conversation text lives only in this reducer's memory: it is never
 * written to storage, and `reset`, `locked` and `unpaired` all drop it.
 */
export interface Line {
  id: number;
  side: "staff" | "customer";
  original: string;
  translated: string;
}

export type CounterState =
  | { phase: "unpaired" }
  | { phase: "idle" }
  | { phase: "conversation"; language: string; lines: Line[] }
  | { phase: "locked" };

export type CounterAction =
  | { type: "paired" }
  | { type: "pickLanguage"; code: string }
  | { type: "addLine"; line: Line }
  | { type: "reset" }
  | { type: "locked" }
  | { type: "unlocked" }
  | { type: "unpaired" };

export function counterReducer(state: CounterState, action: CounterAction): CounterState {
  switch (action.type) {
    case "unpaired":
      return { phase: "unpaired" };
    case "paired":
      return state.phase === "unpaired" ? { phase: "idle" } : state;
    case "locked":
      return state.phase === "unpaired" ? state : { phase: "locked" };
    case "unlocked":
      return state.phase === "locked" ? { phase: "idle" } : state;
    case "reset":
      return state.phase === "unpaired" || state.phase === "locked" ? state : { phase: "idle" };
    case "pickLanguage":
      return state.phase === "idle" ? { phase: "conversation", language: action.code, lines: [] } : state;
    case "addLine":
      return state.phase === "conversation" ? { ...state, lines: [...state.lines, action.line] } : state;
  }
}

/**
 * Tells in-flight work (a translation or a voice request) whether the conversation it belongs to is still
 * the current one. `bump` on every new customer, reset, lock and unpair so a late answer is dropped.
 */
export function createSessionGuard() {
  let id = 0;
  return {
    current: () => id,
    bump: () => ++id,
    isCurrent: (started: number) => started === id,
  };
}
