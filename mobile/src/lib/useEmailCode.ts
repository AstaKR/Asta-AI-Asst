import { useEffect, useState } from "react";

type Receipt = { sent_to: string; expires_in: number; resend_in: number };

function deadlines(receipt: Receipt) {
  const now = Date.now();
  return {
    sentTo: receipt.sent_to,
    expires: now + receipt.expires_in * 1000,
    resend: now + receipt.resend_in * 1000,
  };
}

export function useEmailCode(initial?: Receipt | null) {
  const [active, setActive] = useState(() => initial ? deadlines(initial) : null);
  const [now, setNow] = useState(Date.now);
  const [code, setCode] = useState("");
  const expired = !!active && now >= active.expires;
  const wait = active ? Math.max(0, Math.ceil((active.resend - now) / 1000)) : 0;
  const ticking = !!active && (!expired || wait > 0);
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [ticking]);

  function begin(receipt?: Receipt) {
    setNow(Date.now());
    setActive(receipt ? deadlines(receipt) : null);
    setCode("");
  }

  return {
    sentTo: active?.sentTo, code, begin, expired, wait,
    enter: (value: string) => setCode(value.replace(/\D/g, "").slice(0, 8)),
    resendLabel: wait ? `Resend in ${wait}s` : "Resend code",
    hint: expired ? "Code expired. Request a new one." : "Enter the latest code from your inbox.",
  };
}
