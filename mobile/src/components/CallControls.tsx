import { Pressable, Text, View } from "react-native";

import { NIGHT } from "./CallStage";
import { Icon, type IconName, fonts } from "./ui";

function Round({ label, icon, onPress, active, alert, disabled }: { label: string; icon: IconName; onPress: () => void; active?: boolean; alert?: boolean; disabled?: boolean }) {
  return (
    <View style={{ alignItems: "center", gap: 4, flex: 1 }}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active, disabled }}
        style={({ pressed }) => ({
          width: 46,
          height: 46,
          borderRadius: 28,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: alert ? "#b3301c" : active ? "#c4cbff" : "#33405c",
          opacity: disabled ? 0.5 : pressed ? 0.75 : 1,
        })}
      >
        <Icon name={icon} size={24} color={alert ? "#fff" : active ? "#1c1712" : NIGHT.ink} />
      </Pressable>
      <Text style={{ fontSize: 11, fontFamily: fonts.sansBold, color: NIGHT.muted }}>{label}</Text>
    </View>
  );
}

/** Bottom bar of the call: Mute, Speaker, Record, and a big red End. */
export function CallControls(props: {
  captions: boolean;
  onCaptions: () => void;
  camera?: { enabled: boolean; toggle: () => void };
  muted: boolean;
  onMute: () => void;
  speaker: boolean;
  onSpeaker: () => void;
  record?: { label: string; active: boolean; onPress: () => void };
  ending: boolean;
  onEnd: () => void;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", backgroundColor: NIGHT.panel, borderRadius: 32, paddingVertical: 10, paddingHorizontal: 4, marginVertical: 8 }}>
      <Round label={props.muted ? "Unmute" : "Mute"} icon={props.muted ? "mic-off" : "mic"} alert={props.muted} onPress={props.onMute} />
      {props.camera && <Round label={props.camera.enabled ? "Camera" : "Cam off"} icon={props.camera.enabled ? "videocam" : "videocam-off"} alert={!props.camera.enabled} onPress={props.camera.toggle} />}
      <Round label="CC" icon="chatbox-ellipses" active={props.captions} onPress={props.onCaptions} />
      <Round label={props.speaker ? "Earpiece" : "Speaker"} icon={props.speaker ? "ear" : "volume-high"} onPress={props.onSpeaker} />
      {props.record ? <Round label={props.record.label} icon="radio-button-on" active={props.record.active} onPress={props.record.onPress} /> : null}
      <View style={{ alignItems: "center", gap: 4, flex: 1 }}>
        <Pressable
          onPress={props.onEnd}
          disabled={props.ending}
          accessibilityRole="button"
          accessibilityLabel={props.ending ? "Ending the call" : "End call"}
          style={({ pressed }) => ({ width: 46, height: 46, borderRadius: 32, alignItems: "center", justifyContent: "center", backgroundColor: "#da354f", opacity: props.ending ? 0.6 : pressed ? 0.8 : 1 })}
        >
          <View style={{ transform: [{ rotate: "135deg" }] }}>
            <Icon name="call" size={23} color="#fff" />
          </View>
        </Pressable>
        <Text style={{ fontSize: 11, fontFamily: fonts.sansBold, color: "#ff9a90" }}>{props.ending ? "Ending…" : "End"}</Text>
      </View>
    </View>
  );
}
