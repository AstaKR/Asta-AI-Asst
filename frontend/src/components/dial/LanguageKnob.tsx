import { LANGUAGE_NAMES, NATIVE_NAMES } from "../../lib/languages";
import { scriptFont } from "../call/TableArt";

const CODES = Object.keys(LANGUAGE_NAMES);
export function LanguageKnob({ label, value, onChange }: { label: string; value: string; onChange: (code: string) => void }) {
  return (
    <label className="dial-language">
      <span>{label}</span>
      <select className={scriptFont(value)} value={value} onChange={e => onChange(e.target.value)} aria-label={label}>
        {CODES.map(code => <option key={code} value={code}>{NATIVE_NAMES[code]}</option>)}
      </select>
    </label>
  );
}
