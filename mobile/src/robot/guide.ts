import { useEffect, useRef } from "react";
import type { ViewInstance } from "react-native";

/** Places on the screens the robot can fly to and point at. */
export type GuideTarget = "dial-call";

const targets = new Map<GuideTarget, ViewInstance>();

/** Put the returned ref on a View (with collapsable={false}) to let the robot point at it. */
export function useGuideTarget(id: GuideTarget) {
  const ref = useRef<ViewInstance | null>(null);
  useEffect(() => {
    const view = ref.current;
    if (view) targets.set(id, view);
    return () => {
      if (targets.get(id) === view) targets.delete(id);
    };
  });
  return ref;
}

/** Where a target is on the screen now, or null when it is not there. */
export function measureTarget(id: GuideTarget): Promise<{ x: number; y: number; width: number; height: number } | null> {
  const view = targets.get(id);
  if (!view) return Promise.resolve(null);
  return new Promise((resolve) => view.measureInWindow((x, y, width, height) => resolve(width ? { x, y, width, height } : null)));
}
