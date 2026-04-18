interface TabBarProps {
  activeTab: "midi" | "transcription";
  onTabChange: (tab: "midi" | "transcription") => void;
}

export function TabBar({ activeTab, onTabChange }: TabBarProps) {
  const tabStyle = (tab: "midi" | "transcription") => ({
    background: activeTab === tab ? "rgba(68,170,255,0.15)" : "none",
    border: `1px solid ${activeTab === tab ? "rgba(68,170,255,0.35)" : "rgba(255,255,255,0.1)"}`,
    borderRadius: 4,
    color: activeTab === tab ? "#4af" : "#555",
    fontSize: 10,
    cursor: "pointer" as const,
    padding: "2px 9px",
    letterSpacing: 1.5,
    transition: "all 0.15s",
  });

  return (
    <div style={{ display: "flex", gap: 4 }}>
      <button style={tabStyle("midi")} onClick={() => onTabChange("midi")}>
        MIDI
      </button>
      <button
        style={tabStyle("transcription")}
        onClick={() => onTabChange("transcription")}
      >
        TRANSCRIBE
      </button>
    </div>
  );
}
