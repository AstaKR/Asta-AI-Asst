import { useState } from "react";
import { FlatList, Modal, Pressable, Text, TextInput, View } from "react-native";

import { LANGUAGES } from "../lib/languages";
import { colors, fonts, Icon, styles } from "./ui";

export interface LanguageOption {
  code: string;
  name: string;
  native: string;
  note?: string;
}

/** A searchable list of languages that slides up from the bottom. */
export function LanguageSheet({ open, title, options, value, onPick, onClose }: {
  open: boolean;
  title: string;
  options: LanguageOption[];
  value: string;
  onPick: (code: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((l) => l.name.toLowerCase().includes(q) || l.native.toLowerCase().includes(q)) : options;
  const close = () => {
    setQuery("");
    onClose();
  };
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Close" onPress={close} style={{ flex: 1, minHeight: 60, backgroundColor: "rgba(12,19,35,0.6)" }} />
        <View style={{ height: options.length > 8 ? "75%" : undefined, backgroundColor: colors.surface, padding: 16, paddingBottom: 28 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text accessibilityRole="header" style={{ fontFamily: fonts.display, fontSize: 20, color: colors.ink }}>{title}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
              <Icon name="close" size={22} color={colors.muted} />
            </Pressable>
          </View>
          {options.length > 8 && (
            <TextInput value={query} onChangeText={setQuery} placeholder="Search" placeholderTextColor={colors.muted}
              accessibilityLabel="Search languages" autoCorrect={false} style={[styles.input, { marginBottom: 6 }]} />
          )}
          <FlatList
            data={shown}
            keyExtractor={(l) => l.code || "none"}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={24}
            ListEmptyComponent={<Text style={{ color: colors.muted, padding: 12 }}>No language found.</Text>}
            renderItem={({ item: l }) => {
              const on = l.code === value;
              return (
                <Pressable accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { onPick(l.code); close(); }}
                  style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 50, paddingHorizontal: 12, borderRadius: 12, backgroundColor: on ? colors.brandSoft : undefined }}>
                  <Text style={{ fontSize: 17, fontFamily: fonts.sansBold, color: on ? colors.brand : colors.ink }}>{l.native}</Text>
                  {l.native !== l.name && <Text style={{ color: colors.muted }}>{l.name}</Text>}
                  <View style={{ flex: 1 }} />
                  {l.note ? <Text style={{ fontSize: 12, color: colors.muted }}>{l.note}</Text> : null}
                  {on ? <Icon name="checkmark" size={18} color={colors.brand} /> : null}
                </Pressable>
              );
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

/** A box that shows the chosen language and opens the list. */
export function LanguageField({ label, options = LANGUAGES, value, onChange }: { label: string; options?: LanguageOption[]; value: string; onChange: (code: string) => void }) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((l) => l.code === value);
  const text = chosen ? (chosen.native === chosen.name ? chosen.name : `${chosen.native} · ${chosen.name}`) : "Choose a language";
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={styles.label}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${chosen?.name ?? "not chosen"}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(true)}
        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface }}>
        <Text style={{ fontSize: 16, fontFamily: fonts.sansBold, color: chosen ? colors.ink : colors.muted }}>{text}</Text>
        <Icon name="chevron-down" size={16} color={colors.brand} />
      </Pressable>
      <LanguageSheet open={open} title={label} options={options} value={value} onPick={onChange} onClose={() => setOpen(false)} />
    </View>
  );
}
