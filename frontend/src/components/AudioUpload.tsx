import { useState } from "react";

interface AudioUploadProps {
  onFile: (path: string) => void;
  disabled?: boolean;
}

export function AudioUpload({ onFile, disabled }: AudioUploadProps) {
  const [filename, setFilename] = useState<string>("");
  const [hover, setHover] = useState(false);

  async function handleClick() {
    if (disabled) return;
    // Dynamically import to avoid issues if bindings not yet generated
    const { PickAudioFile } = await import("../../wailsjs/go/main/App");
    const path = await PickAudioFile();
    if (path) {
      setFilename(path.split("/").pop() ?? path);
      onFile(path);
    }
  }

  return (
    <div
      onClick={handleClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        border: `1px dashed ${hover && !disabled ? "rgba(68,170,255,0.6)" : "rgba(255,255,255,0.15)"}`,
        borderRadius: 8,
        padding: "12px 20px",
        cursor: disabled ? "default" : "pointer",
        textAlign: "center",
        transition: "border-color 0.15s",
        background: hover && !disabled ? "rgba(68,170,255,0.05)" : "transparent",
        flex: 1,
      }}
    >
      <div style={{ fontSize: 11, color: "#555", letterSpacing: 1 }}>
        AUDIO FILE
      </div>
      <div
        style={{
          fontSize: 12,
          color: filename ? "#8cf" : "#444",
          marginTop: 4,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          maxWidth: 200,
        }}
      >
        {filename || "click to browse"}
      </div>
    </div>
  );
}
