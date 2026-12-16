import React, { useState, useEffect } from "react";
import { View, Text, Switch, StyleSheet, TextInput, Alert } from "react-native";
import { Ionicons } from "@expo/vector-icons";

interface SettingsScreenProps {
  navigation: any;
}

export function SettingsScreen({ navigation }: SettingsScreenProps) {
  const [settings, setSettings] = useState({
    theme: "light" as "light" | "dark",
    autoSaveMemory: true,
    confirmDestructive: true,
    maxSteps: 8,
    autoUpdate: true,
  });
  const [saved, setSaved] = useState(false);
  const [version, setVersion] = useState("");

  useEffect(() => {
    // Load settings from storage
    // For now, use defaults
    setVersion("0.5.0");
  }, []);

  const handleChange = (key: string, value: any) => {
    setSettings(prev => ({ ...prev, [key]: value }));
    setSaved(false);
  };

  const handleSave = async () => {
    // Save settings to storage
    Alert.alert("Saved", "Settings have been saved");
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Settings</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Appearance</Text>
          <View style={styles.card}>
            <View style={styles.settingRow}>
              <View style={styles.settingInfo}>
                <Text style={styles.settingTitle}>Theme</Text>
                <Text style={styles.settingDescription}>Choose light or dark mode</Text>
              </View>
              <View style={styles.themePicker}>
                <TouchableOpacity
                  style={[styles.themeOption, settings.theme === "light" && styles.themeOptionActive]}
                  onPress={() => setSettings({ ...settings, theme: "light" })}
                >
                  <Text style={[styles.themeOptionText, settings.theme === "light" && styles.themeOptionTextActive]}>Light</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.themeOption, settings.theme === "dark" && styles.themeOptionActive]}
                  onPress={() => setSettings({ ...settings, theme: "dark" })}
                >
                  <Text style={[styles.themeOptionText, settings.theme === "dark" && styles.themeOptionTextActive]}>Dark</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Behavior</Text>
          <View style={styles.card}>
            <View style={styles.settingRow}>
              <View style={styles.settingInfo}>
                <Text style={styles.settingTitle}>Auto-save memories</Text>
                <Text style={styles.settingDescription}>Automatically save important facts from conversations</Text>
              </View>
              <Switch
                value={settings.autoSaveMemory}
                onValueChange={value => setSettings(prev => ({ ...prev, autoSaveMemory: value }))}
                thumbColor="#007AFF"
                trackColor={{ false: "#e0e0e0", true: "#007AFF" }}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={styles.settingInfo}>
                <Text style={styles.settingTitle}>Confirm destructive actions</Text>
                <Text style={styles.settingDescription}>Ask before executing destructive operations</Text>
              </View>
              <Switch
                value={settings.confirmDestructive}
                onValueChange={value => setSettings(prev => ({ ...prev, confirmDestructive: value }))}
                thumbColor="#007AFF"
                trackColor={{ false: "#e0e0e0", true: "#007AFF" }}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={styles.settingInfo}>
                <Text style={styles.settingTitle}>Auto-update</Text>
                <Text style={styles.settingDescription}>Automatically check for and install updates</Text>
              </View>
              <Switch
                value={settings.autoUpdate}
                onValueChange={value => setSettings(prev => ({ ...prev, autoUpdate: value }))}
                thumbColor="#007AFF"
                trackColor={{ false: "#e0e0e0", true: "#007AFF" }}
              />
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Agent</Text>
          <View style={styles.card}>
            <View style={styles.settingRow}>
              <View style={styles.settingInfo}>
                <Text style={styles.settingTitle}>Max Steps per Turn</Text>
                <Text style={styles.settingDescription}>Maximum number of steps the agent can take per turn</Text>
              </View>
              <TextInput
                style={styles.numberInput}
                value={settings.maxSteps.toString()}
                onChangeText={text => {
                  const val = parseInt(text) || 8;
                  setSettings(prev => ({ ...prev, maxSteps: Math.max(1, Math.min(32, val)) }));
                }}
                keyboardType="numeric"
                style={styles.numberInput}
              />
            </View>
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>About</Text>
        <View style={styles.card}>
          <View style={styles.cardBody}>
            <View style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 16, marginBottom: 16 }}>
              <View style={{
                width: 64,
                height: 64,
                borderRadius: 12,
                backgroundColor: "#2d5a27",
                justifyContent: "center",
                alignItems: "center",
              }}>
                <Ionicons name="logo-android" size={32} color="white" />
              </View>
              <View>
                <Text style={{ fontSize: 18, fontWeight: "700", color: "#1a1a1a" }}>BUDDY Mobile</Text>
                <Text style={{ color: "#888", fontSize: 14 }}>Version {version}</Text>
              </View>
            </View>
            <View style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 14, color: "#666" }}>
              <Text><strong>Core:</strong> TypeScript + React Native + Expo</Text>
              <Text><strong>Runtime:</strong> Node.js 22 + Hermes</Text>
              <Text><strong>License:</strong> MIT</Text>
            </View>
          </View>
        </View>
      </View>

      <View style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 24 }}>
        <Button title={saved ? "Saved!" : "Save Settings"} onPress={handleSave} disabled={saved} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f7f3e8",
  },
  header: {
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
    backgroundColor: "#fff",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#2d5a27",
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    color: "#888",
    marginBottom: 12,
    marginLeft: 4,
  },
  card: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#e0e0e0",
    borderRadius: 12,
    overflow: "hidden",
  },
  cardBody: {
    padding: 16,
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
  },
  divider: {
    height: 1,
    backgroundColor: "#e0e0e0",
    marginHorizontal: 16,
  },
  settingInfo: {
    flex: 1,
  },
  settingTitle: {
    fontSize: 15,
    fontWeight: "500",
    color: "#1a1a1a",
    marginBottom: 2,
  },
  settingDescription: {
    fontSize: 12,
    color: "#888",
  },
  settingTitle: {
    fontSize: 15,
    fontWeight: "500",
    color: "#1a1a1a",
    marginBottom: 2,
  },
  settingDescription: {
    fontSize: 12,
    color: "#888",
  },
  divider: {
    height: 1,
    backgroundColor: "#e0e0e0",
    marginHorizontal: 16,
  },
  themePicker: {
    flexDirection: "row",
    gap: 12,
  },
  themeOption: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "#e0e0e0",
    backgroundColor: "#fff",
    alignItems: "center",
  },
  themeOptionActive: {
    borderColor: "#2d5a27",
    backgroundColor: "#e8f5e9",
  },
  themeOptionText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#666",
  },
  themeOptionTextActive: {
    color: "#2d5a27",
    fontWeight: "600",
  },
  switch: {
    transform: [{ scaleX: 0.9 }, { scaleY: 0.9 }],
  },
  numberInput: {
    width: 80,
    height: 40,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 16,
    textAlign: "center",
    backgroundColor: "#fff",
  },
  themeOptionText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#666",
  },
  themeOptionTextActive: {
    color: "#2d5a27",
    fontWeight: "600",
  },
  switch: {
    transform: [{ scaleX: 0.9 }, { scaleY: 0.9 }],
  },
  numberInput: {
    width: 80,
    height: 40,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 16,
    textAlign: "center",
    backgroundColor: "#fff",
  },
  themePicker: {
    flexDirection: "row",
    gap: 12,
  },
  themeOption: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "#e0e0e0",
    backgroundColor: "#fff",
    alignItems: "center",
  },
  themeOptionActive: {
    borderColor: "#2d5a27",
    backgroundColor: "#e8f5e9",
  },
  themeOptionText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#666",
  },
  themeOptionTextActive: {
    color: "#2d5a27",
    fontWeight: "600",
  },
  switch: {
    transform: [{ scaleX: 0.9 }, { scaleY: 0.9 }],
  },
  numberInput: {
    width: 80,
    height: 40,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 16,
    textAlign: "center",
    backgroundColor: "#fff",
  },
  themePicker: {
    flexDirection: "row",
    gap: 12,
  },
  themeOption: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "#e0e0e0",
    backgroundColor: "#fff",
    alignItems: "center",
  },
  themeOptionActive: {
    borderColor: "#2d5a27",
    backgroundColor: "#e8f5e9",
  },
  themeOptionText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#666",
  },
  themeOptionTextActive: {
    color: "#2d5a27",
    fontWeight: "600",
  },
  switch: {
    transform: [{ scaleX: 0.9 }, { scaleY: 0.9 }],
  },
  numberInput: {
    width: 80,
    height: 40,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 16,
    textAlign: "center",
    backgroundColor: "#fff",
  },
  themePicker: {
    flexDirection: "row",
    gap: 12,
  },
  themeOption: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "#e0e0e0",
    backgroundColor: "#fff",
    alignItems: "center",
  },
  themeOptionActive: {
    borderColor: "#2d5a27",
    backgroundColor: "#e8f5e9",
  },
  themeOptionText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#666",
  },
  themeOptionTextActive: {
    color: "#2d5a27",
    fontWeight: "600",
  },
  switch: {
    transform: [{ scaleX: 0.9 }, { scaleY: 0.9 }],
  },
  numberInput: {
    width: 80,
    height: 40,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 16,
    textAlign: "center",
    backgroundColor: "#fff",
  },
  themePicker: {
    flexDirection: "row",
    gap: 12,
  },
  themeOption: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "#e0e0e0",
    backgroundColor: "#fff",
    alignItems: "center",
  },
  themeOptionActive: {
    borderColor: "#2d5a27",
    backgroundColor: "#e8f5e9",
  },
  themeOptionText: {
    fontSize: 14,
    fontWeight: "500",
    color: "#666",
  },
  themeOptionTextActive: {
    color: "#2d5a27",
    fontWeight: "600",
  },
  switch: {
    transform: [{ scaleX: 0.9 }, { scaleY: 0.9 }],
  },
  numberInput: {
    width: 80,
    height: 40,
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 16,
    textAlign: "center",
    backgroundColor: "#fff",
  },
}