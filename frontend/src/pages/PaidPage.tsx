import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { planApi } from "../api";
import { useAuth } from "../auth";
import { planEnd } from "../lib/plans";
import type { MyPlan } from "../types";

const TRIES = 6;
const WAIT_MS = 2500;

/** Where Razorpay sends people after paying. The web address proves nothing, so the server asks Razorpay. */
export function PaidPage() {
  const { user, loading } = useAuth();
  const [state, setState] = useState<"checking" | "done" | "waiting">("checking");
  const [plan, setPlan] = useState<MyPlan | null>(null);

  useEffect(() => {
    if (!user) return;
    let stop = false;
    void (async () => {
      for (let i = 0; i < TRIES && !stop; i++) {
        const res = await planApi.check().catch(() => null);
        if (stop) return;
        if (res?.paid) {
          setPlan(res);
          setState("done");
          return;
        }
        await new Promise((r) => setTimeout(r, WAIT_MS));
      }
      if (!stop) setState("waiting");
    })();
    return () => {
      stop = true;
    };
  }, [user]);

  if (loading) return null;
  const end = plan && planEnd(plan);
  const [title, text] = !user
    ? ["Go back to the Asta Talk app", "If you paid, your plan shows in Settings, under Your plan, within a minute."]
    : state === "done"
      ? [`Your plan is ${plan?.plan?.name}`, end?.text ?? ""]
      : state === "waiting"
        ? ["We have not received a payment yet", "If money left your account, your plan starts by itself as soon as Razorpay confirms it. Please don't pay again right away."]
        : ["Checking your payment…", "This takes a few seconds."];

  return (
    <main className="grid min-h-screen place-items-center bg-bg p-6">
      <div className="card w-full max-w-md p-8 text-center" role="status">
        <img src="/favicon.svg" alt="" width={44} height={44} className="mx-auto" />
        <h1 className="page-title mt-5 text-[1.4rem]">{title}</h1>
        {text && <p className="mt-2 text-sm text-muted">{text}</p>}
        {user && state !== "checking" && (
          <Link to="/settings#usage" className="btn-primary mt-6 inline-flex">
            Open Plan &amp; usage
          </Link>
        )}
      </div>
    </main>
  );
}
