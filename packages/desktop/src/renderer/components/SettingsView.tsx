import React, { useState, useEffect } from "react";

interface SettingsViewProps {
  config: any;
  version: string;
}

function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} disabled={disabled} />
      <span className="switch-slider" />
    </label>
  );
}

export function SettingsView({ config, version }: SettingsViewProps) {
  const [settings, setSettings] = useState({
    theme: "light",
    autoSaveMemory: true,
    confirmDestructive: true,
    maxSteps: 8,
    autoUpdate: true,
  });
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (config) {
      setSettings(prev => ({ ...prev, ...config }));
    }
  }, [config]);

  const handleChange = (key: string, value: any) => {
    setSettings(prev => ({ ...prev, [key]: value }));
    setSaved(false);
  };

  const handleSave = async () => {
    await window.buddyApi.config.set(settings);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div style={{ padding: "24px", maxWidth: "700px", margin: "0 auto" }}>
      <div style={{ marginBottom: "24px" }}>
        <h1 style={{ fontSize: "1.5rem", fontWeight: 700, marginBottom: "8px" }}>Settings</h1>
        <p style={{ color: "var(--text-muted)" }}>Configure BUDDY Desktop preferences</p>
      </div>

      <div className="settings-section">
        <h2 className="settings-section-title">Appearance</h2>
        <div className="card">
          <div className="card-body">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontWeight: 500, marginBottom: "4px" }}>Theme</div>
                <div style={{ fontSize: "0.8125rem", color: "var(--text-muted)" }}>Choose light or dark mode</div>
              </div>
              <select
                className="form-select"
                style={{ width: "auto" }}
                value={settings.theme}
                onChange={e => handleChange("theme", e.target.value)}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="system">System</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <h2 className="settings-section-title">Behavior</h2>
        <div className="card">
          <div className="card-body" style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontWeight: 500, marginBottom: "4px" }}>Auto-save memories</div>
                <div style={{ fontSize: "0.8125rem", color: "var(--text-muted)" }}>Automatically save important facts from conversations</div>
              </div>
              <Switch checked={settings.autoSaveMemory} onChange={v => handleChange("autoSaveMemory", v)} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontWeight: 500, marginBottom: "4px" }}>Confirm destructive actions</div>
                <div style={{ fontSize: "0.8125rem", color: "var(--text-muted)" }}>Ask before executing destructive operations</div>
              </div>
              <Switch checked={settings.confirmDestructive} onChange={v => handleChange("confirmDestructive", v)} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontWeight: 500, marginBottom: "4px" }}>Auto-update</div>
                <div style={{ fontSize: "0.8125rem", color: "var(--text-muted)" }}>Automatically check for and install updates</div>
              </div>
              <Switch checked={settings.autoUpdate} onChange={v => handleChange("autoUpdate", v)} />
            </div>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <h2 className="settings-section-title">Agent</h2>
        <div className="card">
          <div className="card-body">
            <div className="form-group">
              <label className="form-label">Max Steps per Turn</label>
              <input
                className="form-input"
                type="number"
                min="1"
                max="32"
                value={settings.maxSteps}
                onChange={e => handleChange("maxSteps", parseInt(e.target.value) || 8)}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <h2 className="settings-section-title">About</h2>
        <div className="card">
          <div className="card-body">
            <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "16px" }}>
              <div style={{
                width: "64px",
                height: "64px",
                borderRadius: "var(--radius-lg)",
                background: "var(--accent-forest)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "white",
              }}>
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect width="24" height="24" rx="4" />
                  <path d="M6 10h12M6 14h8M6 18h12" stroke="white" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              </div>
              <div>
                <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>BUDDY Desktop</div>
                <div style={{ color: "var(--text-muted)", fontSize: "0.875rem" }}>Version {version}</div>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.875rem", color: "var(--text-secondary)" }}>
              <div><strong>Core:</strong> TypeScript + Electron</div>
              <div><strong>Runtime:</strong> Node.js 22 + Electron 32</div>
              <div><strong>License:</strong> MIT</div>
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", justifyContent: "flex-end", gap: "12px", marginTop: "24px" }}>
        <button className="btn" onClick={handleSave} disabled={saved}>
          {saved ? "Saved!" : "Save Settings"}
        </button>
      </div>
    </div>
  );
}