import { useState } from "react";

interface YoutubeInputProps {
  onSubmit: (url: string) => void;
  disabled?: boolean;
}

function isValidYouTubeUrl(url: string): boolean {
  return /^https?:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)/.test(url.trim());
}

export function YoutubeInput({ onSubmit, disabled }: YoutubeInputProps) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  function handleSubmit() {
    const trimmed = url.trim();
    if (!isValidYouTubeUrl(trimmed)) {
      setError("Enter a valid YouTube URL");
      return;
    }
    setError("");
    onSubmit(trimmed);
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === "Enter") handleSubmit();
  }

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
      <div style={{ fontSize: 11, color: "#555", letterSpacing: 1, marginBottom: 2 }}>
        YOUTUBE URL
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <input
          value={url}
          onChange={(e) => { setUrl(e.target.value); setError(""); }}
          onKeyDown={handleKey}
          placeholder="https://youtube.com/watch?v=..."
          disabled={disabled}
          style={{
            flex: 1,
            background: "rgba(255,255,255,0.05)",
            border: `1px solid ${error ? "rgba(255,80,80,0.5)" : "rgba(255,255,255,0.12)"}`,
            borderRadius: 6,
            color: "#ccc",
            fontSize: 11,
            padding: "5px 10px",
            outline: "none",
            fontFamily: "inherit",
          }}
        />
        <button
          onClick={handleSubmit}
          disabled={disabled || !url.trim()}
          style={{
            background: "rgba(68,170,255,0.15)",
            border: "1px solid rgba(68,170,255,0.3)",
            borderRadius: 6,
            color: "#4af",
            fontSize: 10,
            cursor: disabled || !url.trim() ? "default" : "pointer",
            padding: "5px 12px",
            letterSpacing: 1,
            opacity: disabled || !url.trim() ? 0.4 : 1,
          }}
        >
          GO
        </button>
      </div>
      {error && (
        <div style={{ fontSize: 10, color: "#f66", marginTop: 2 }}>{error}</div>
      )}
    </div>
  );
}
