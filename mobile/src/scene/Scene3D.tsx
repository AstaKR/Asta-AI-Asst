import { useEffect, useRef, useState, type ComponentType, type ReactNode, type Ref } from "react";
import { AccessibilityInfo, AppState, View, type ViewStyle } from "react-native";
import { WebView as NativeWebView } from "react-native-webview";

import { SCENE_HTML } from "./html";

/** react-native-webview 14.0's own types do not fit React Native 0.88 (its props come out as `never`), so the parts used here are typed by hand. */
interface WebViewHandle {
  injectJavaScript: (script: string) => void;
}
const WebView = NativeWebView as unknown as ComponentType<{
  ref?: Ref<WebViewHandle>;
  source: { html: string };
  originWhitelist: string[];
  injectedJavaScriptBeforeContentLoaded: string;
  onMessage: (e: { nativeEvent: { data: string } }) => void;
  onRenderProcessGone: () => void;
  onContentProcessDidTerminate: () => void;
  androidLayerType: "none" | "software" | "hardware";
  scrollEnabled: boolean;
  setSupportMultipleWindows: boolean;
  style: ViewStyle;
}>;

export type RobotMood = "idle" | "listening" | "thinking" | "talking" | "happy";
export type PeoplePhase = "idle" | "listening" | "thinking" | "speaking";
export type SceneState =
  | { kind: "robot"; state: RobotMood; /** Arm held out: -1 left, 1 right. */ point?: -1 | 0 | 1 }
  | { kind: "people"; phase: PeoplePhase; speaker: "left" | "right"; from: string; to: string };

/** Draws one of the 3D scenes. Decorative: screens say the same thing in text. `fallback` shows if the phone cannot do 3D. */
export function Scene3D({ state, paused = false, fallback, style }: { state: SceneState; paused?: boolean; fallback: ReactNode; style?: ViewStyle }) {
  const web = useRef<WebViewHandle>(null);
  const [ready, setReady] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [away, setAway] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const app = AppState.addEventListener("change", (s) => setAway(s !== "active"));
    AccessibilityInfo.isReduceMotionEnabled().then(setReduced).catch(() => undefined);
    const motion = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      app.remove();
      motion.remove();
    };
  }, []);

  const message = JSON.stringify({ ...state, paused: paused || away, reduced });
  useEffect(() => {
    if (ready) web.current?.injectJavaScript(`window.asta&&window.asta.set(${message});true;`);
  }, [ready, message]);

  if (unsupported) return <View style={[{ alignItems: "center", justifyContent: "center" }, style]}>{fallback}</View>;
  return (
    <View style={style} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <WebView
        ref={web}
        source={{ html: SCENE_HTML }}
        originWhitelist={["about:*"]}
        injectedJavaScriptBeforeContentLoaded={`window.ASTA_INITIAL=${message};true;`}
        onMessage={(e) => {
          const type = (JSON.parse(e.nativeEvent.data) as { type: string }).type;
          if (type === "ready") setReady(true);
          else setUnsupported(true);
        }}
        onRenderProcessGone={() => setUnsupported(true)}
        onContentProcessDidTerminate={() => setUnsupported(true)}
        androidLayerType="hardware"
        scrollEnabled={false}
        setSupportMultipleWindows={false}
        style={{ flex: 1, backgroundColor: "transparent" }}
      />
    </View>
  );
}
