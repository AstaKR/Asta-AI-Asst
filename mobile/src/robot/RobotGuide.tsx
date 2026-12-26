import { usePathname } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, PanResponder, Pressable, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../auth";
import { Icon, colors, fonts } from "../components/ui";
import { Scene3D } from "../scene/Scene3D";
import { measureTarget } from "./guide";
import { useRobot } from "./RobotProvider";
import { FlatRobot, MOOD_TEXT, RobotTalk } from "./RobotTalk";

const W = 92;
const H = 112;
const EDGE = 8;
/** Screens that need the whole view or the microphone, or show their own 3D scene. */
const HIDDEN = /^\/($|call\/|face|translate|assistant|login|server|add-number|summary\/|meetings\/live)/;

/** The robot floating over the app. Tap it to talk, drag it out of the way; it flies to what it is showing you. */
export function RobotGuide() {
  const { user } = useAuth();
  const path = usePathname();
  if (!user || user.preferences.assistant_robot === false || HIDDEN.test(path)) return null;
  return <Floating />;
}

function Floating() {
  const robot = useRobot();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const bounds = { left: EDGE, right: width - W - EDGE, top: insets.top + EDGE, bottom: height - insets.bottom - H - 76 };
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null); // where the user dragged it; null = the corner
  const [point, setPoint] = useState<-1 | 0 | 1>(0);
  const [open, setOpen] = useState(false);
  const home = { x: clamp(spot?.x ?? bounds.right, bounds.left, bounds.right), y: clamp(spot?.y ?? bounds.bottom, bounds.top, bounds.bottom) };
  const [pos] = useState(() => new Animated.ValueXY(home));
  const live = useRef({ home, bounds, error: robot.error });

  useEffect(() => {
    live.current = { home, bounds, error: robot.error };
  });

  useEffect(() => {
    Animated.spring(pos, { toValue: { x: home.x, y: home.y }, useNativeDriver: false, friction: 7 }).start();
  }, [pos, home.x, home.y]);

  // Fly next to the thing to press, hold an arm out towards it, then go back.
  const { target } = robot;
  const flown = useRef(target?.n);
  useEffect(() => {
    if (!target || flown.current === target.n) return;
    let back: ReturnType<typeof setTimeout> | undefined;
    const go = setTimeout(async () => {
      const at = await measureTarget(target.id);
      flown.current = target.n;
      if (!at) return;
      const b = live.current.bounds;
      const onLeft = at.x - W >= b.left;
      const to = { x: clamp(onLeft ? at.x - W : at.x + at.width, b.left, b.right), y: clamp(at.y + at.height / 2 - H * 0.6, b.top, b.bottom + 60) };
      setPoint(onLeft ? 1 : -1);
      Animated.timing(pos, { toValue: to, duration: 900, easing: Easing.inOut(Easing.cubic), useNativeDriver: false }).start();
      back = setTimeout(() => {
        setPoint(0);
        if (!live.current.error) setOpen(false); // shown and said; leave the screen clear
        Animated.spring(pos, { toValue: live.current.home, useNativeDriver: false, friction: 7 }).start();
      }, 6000);
    }, 900); // let the new screen settle first
    return () => {
      clearTimeout(go);
      if (back) clearTimeout(back);
    };
  }, [target, pos]);

  const { left, right, top, bottom } = bounds;
  const pan = useMemo(
    () =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.hypot(g.dx, g.dy) > 8,
      onPanResponderGrant: () => {
        setPoint(0);
        pos.stopAnimation();
        pos.extractOffset();
      },
      onPanResponderMove: Animated.event([null, { dx: pos.x, dy: pos.y }], { useNativeDriver: false }),
      onPanResponderRelease: () => {
        pos.flattenOffset();
        pos.stopAnimation(({ x, y }) => {
          const to = { x: clamp(x, left, right), y: clamp(y, top, bottom) };
          setSpot(to);
          Animated.spring(pos, { toValue: to, useNativeDriver: false, friction: 7 }).start();
        });
      },
      onPanResponderTerminate: () => pos.flattenOffset(),
    }),
    [pos, left, right, top, bottom, setPoint, setSpot],
  );

  function tap() {
    setOpen(true);
    robot.tapMic();
  }

  const showBubble = open && (robot.mood !== "idle" || robot.heard || robot.said || robot.error);
  return (
    <View pointerEvents="box-none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      {showBubble ? (
        <View
          style={{
            position: "absolute",
            left: 12,
            right: 12,
            // Next to the robot; at the top while it points, so what it points at stays in view.
            ...(point ? { top: bounds.top } : home.y > height / 2 ? { bottom: height - home.y + 8 } : { top: home.y + H + 8 }),
            backgroundColor: colors.surface,
            borderWidth: 1,
            borderColor: colors.line,
            boxShadow: "0 6px 20px rgba(20, 36, 61, 0.16)",
            borderRadius: 20,
            padding: 14,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ flex: 1, fontSize: 12, fontFamily: fonts.sansBold, letterSpacing: 0.6, color: colors.chilliText }}>{MOOD_TEXT[robot.mood]}</Text>
            <Pressable
              onPress={() => {
                setOpen(false);
                if (robot.mood === "idle") robot.clear();
              }}
              accessibilityRole="button"
              accessibilityLabel="Close the robot's message"
              hitSlop={12}
            >
              <Icon name="close" size={20} />
            </Pressable>
          </View>
          <RobotTalk />
        </View>
      ) : null}
      {/* While pointing it may cover a button: let taps through. */}
      <Animated.View pointerEvents={point ? "none" : "auto"} {...pan.panHandlers} style={{ position: "absolute", width: W, height: H, transform: pos.getTranslateTransform() }}>
        <Pressable onPress={tap} accessibilityRole="button" accessibilityLabel={`Robot helper. ${MOOD_TEXT[robot.mood]}`} accessibilityHint="Say who to call, what to translate, or what to open" style={{ flex: 1 }}>
          <Scene3D state={{ kind: "robot", state: robot.mood, point }} fallback={<FlatRobot size={64} />} style={{ flex: 1 }} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

function clamp(v: number, min: number, max: number) {
  return Math.min(Math.max(v, min), Math.max(min, max));
}
