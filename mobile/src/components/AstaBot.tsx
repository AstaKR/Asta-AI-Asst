import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, View } from "react-native";

export function AstaBot({ active = false, mood }: { active?: boolean; mood?: "listening" | "thinking" | "speaking" }) {
  const [lift] = useState(() => new Animated.Value(0));
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    lift.setValue(0);
    if (reduce) return;
    const duration = mood === "speaking" ? 210 : active ? 430 : 1550;
    const loop = Animated.loop(Animated.sequence([1, 0].map((toValue) =>
      Animated.timing(lift, { toValue, duration, useNativeDriver: true, isInteraction: false })
    )));
    loop.start();
    return () => loop.stop();
  }, [active, lift, reduce, mood]);
  return (
    <Animated.View accessible={false} style={{ alignSelf: "center", marginVertical: 9, width: 72, height: 56, alignItems: "center", justifyContent: "center",
      transform: [{ translateY: Animated.multiply(lift, -6) }, { rotate: lift.interpolate({inputRange:[0,1],outputRange:mood === "listening" ? ["-12deg","-6deg"] : ["-4deg","5deg"]}) }] }}>
      <View style={{ position:"absolute", width:72, height:24, backgroundColor:mood === "listening" ? "#0EAE96" : "#6B65EB", borderRadius:12 }} />
      <View style={{ width:62, height:52, borderRadius:24, backgroundColor:"#E2E9FF", borderWidth:2, borderColor:"#CAD5FA", alignItems:"center", justifyContent:"center" }}>
        <View style={{ width:50, height:35, borderRadius:16, backgroundColor:"#182344", alignItems:"center", justifyContent:"center", flexDirection:"row", gap:12 }}>
          {[0,1].map((i) => <Animated.View key={i} style={{ width:6, height:12, borderRadius:4, backgroundColor:"#91FAFF", transform:[{scaleY:mood === "thinking" ? lift.interpolate({inputRange:[0,1],outputRange:i ? [0.4,1] : [1,0.4]}) : 1}] }} />)}
          <Animated.View style={{position:"absolute",bottom:5,width:9,height:4,borderBottomLeftRadius:6,borderBottomRightRadius:6,backgroundColor:"#91FAFF",transform:[{scaleY:mood === "speaking" ? lift.interpolate({inputRange:[0,1],outputRange:[0.5,1.8]}) : 1}]}} />
        </View>
      </View>
    </Animated.View>
  );
}
