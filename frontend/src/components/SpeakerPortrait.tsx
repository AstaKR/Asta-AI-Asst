/** Each face looks toward the other person. The eyes and mouth animate independently. */
export function SpeakerPortrait({ bun }: { bun: boolean }) {
  const skin = bun ? "#c9734e" : "#eb9965";
  const hair = "#242036";
  return (
    <svg className="portrait" viewBox="0 0 240 240" aria-hidden="true">
      <g transform={bun ? undefined : "translate(240 0) scale(-1 1)"}>
        <circle cx="120" cy="127" r="107" fill={bun ? "#ffe4ce" : "#d1e7ff"} />
        <path fill={bun ? "#ed925a" : "#598ae5"} d="M193 32q1 14 13 15-12 1-13 15-2-13-13-15 11-2 13-15M213 69q0 8 8 9-8 0-8 9-1-9-9-9 8-1 9-9M30 118q1 11 10 12-9 1-10 12-1-11-11-12 10-1 11-12"/>
        {bun && <path fill={hair} d="M55 96q-3 36-12 49-10 31 25 43l82-4q37-8 24-42l-6-47Z"/>}
        <path fill={bun ? "#df513e" : "#4265d8"} d="M37 194q17-33 75-33 68-1 90 35a107 107 0 0 1-165-2"/>
        <path fill={bun ? "#ffad71" : "#91baff"} d="M79 166q31 51 65-3l-17-6-35 2Z"/>
        <path fill={skin} d="M92 130h37v37q-21 25-37 0Z"/>
        <path fill="#75312e" opacity=".38" d="M92 138h37v28q-24-3-37-22Z"/>
        <g className="portrait-head">
          {bun ? <>
            <circle cx="78" cy="43" r="34" fill={hair}/>
            <path stroke="#ffb446" strokeWidth="8" fill="none" d="M49 65q14-22 47-14"/>
          </> : <path fill={hair} d="M54 97Q29 80 54 65q-10-16 15-20 5-25 38-18 24-17 52 2 29-4 28 25 17 24-23 38Z"/>}
          <ellipse fill={hair} cx="111" cy="88" rx="61" ry="57"/>
          <path fill={skin} d="M67 102Q47 84 51 111q4 15 20 14 14 30 57 32 42 0 45-40l-3-37-21-26-57 5Z"/>
          <path fill={hair} d={bun ? "M63 97q15 2 19 16l5-29q27-1 50-24 12 19 34 24-4-39-46-42T63 97" : "M66 98q9-1 13 12l6-39q49 17 77-7l11 24q1-56-62-47-52 4-45 57"}/>
          {bun && <><circle cx="67" cy="127" r="7" fill="none" stroke="#ffca55" strokeWidth="4"/><circle cx="132" cy="83" r="3.5" fill="#a32039"/></>}
          <g stroke={hair} strokeLinecap="round" fill="none">
            <path strokeWidth="4" d="M96 92q8-6 17-2m33-1q7-3 14 1"/>
            <path stroke="#98432f" strokeWidth="3" d="M133 104l5 12-7 2"/>
            <path className="portrait-smile" strokeWidth="3.5" d="M117 129q12 12 25 0"/>
          </g>
          <g className="portrait-eyes" fill={hair}>
            {[109,155].map(x => <g key={x}><ellipse cx={x} cy="104" rx="4.6" ry="7"/><circle cx={x+1} cy="102" r="1.6" fill="white"/></g>)}
          </g>
          <ellipse className="portrait-mouth" cx="130" cy="133" rx="10" ry="7" fill="#652637"/>
          <ellipse cx="99" cy="120" rx="10" ry="5" fill="#e05140" opacity=".5"/>
        </g>
        <path fill="none" stroke={bun ? "#ff9872" : "#7698ff"} strokeWidth="5" d="M65 193l8 21m96-22-6 25"/>
      </g>
    </svg>
  );
}
