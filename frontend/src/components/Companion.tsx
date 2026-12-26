import "./assistant.css";

export function Companion({ busy, focused, mood }: { busy: boolean; focused: boolean; mood?: string }) {
  return (
    <div className="asta-art" data-state={mood || (busy ? "busy" : focused ? "focus" : "idle")} aria-hidden="true">
      <div className="asta-shadow" />
      <div className="asta-bot">
        <i className="asta-ear" /><i className="asta-ear right" />
        <div className="asta-shell">
          <div className="asta-visor">
            <div className="asta-eyes"><i /><i /></div>
            <div className="asta-smile" />
          </div>
        </div>
      </div>
      <svg viewBox="0 0 210 130" fill="currentColor">
        <path d="M31 28Q41 28 42 15Q43 28 54 28Q43 29 42 41Q41 29 31 28M162 79Q175 79 176 64Q177 79 190 79Q177 80 176 95Q175 80 162 79"/>
        <circle cx="165" cy="26" r="3" /><circle cx="26" cy="72" r="2.5" />
      </svg>
    </div>
  );
}
