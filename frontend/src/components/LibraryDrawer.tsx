import { useState, useEffect } from "react";
import { GetLibrary, DeleteSong } from "../../wailsjs/go/main/App";
import { SavedSong } from "../types/transcription";

interface LibraryDrawerProps {
  open: boolean;
  onClose: () => void;
  onLoad: (song: SavedSong) => void;
  activeSongId?: string;
}

function formatDuration(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function LibraryDrawer({ open, onClose, onLoad, activeSongId }: LibraryDrawerProps) {
  const [songs, setSongs] = useState<SavedSong[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open) refresh();
  }, [open]);

  async function refresh() {
    setLoading(true);
    try {
      const list = await GetLibrary();
      setSongs((list as SavedSong[]) ?? []);
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    await DeleteSong(id);
    setSongs((prev) => prev.filter((s) => s.id !== id));
  }

  return (
    <>
      {/* Backdrop */}
      {open && (
        <div
          onClick={onClose}
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 40,
            background: "transparent",
          }}
        />
      )}

      {/* Drawer panel */}
      <div
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          width: 230,
          height: "100%",
          background: "rgba(12,12,12,0.98)",
          borderLeft: "1px solid rgba(255,255,255,0.08)",
          zIndex: 50,
          display: "flex",
          flexDirection: "column",
          transform: open ? "translateX(0)" : "translateX(100%)",
          transition: "transform 0.22s cubic-bezier(0.4,0,0.2,1)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
        } as React.CSSProperties}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "11px 14px 10px",
            borderBottom: "1px solid rgba(255,255,255,0.06)",
          }}
        >
          <span style={{ fontSize: 10, letterSpacing: 2.5, color: "#666" }}>
            LIBRARY
          </span>
          <button
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              color: "#555",
              fontSize: 16,
              cursor: "pointer",
              padding: "0 2px",
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>

        {/* Song list */}
        <div style={{ flex: 1, overflowY: "auto", padding: "6px 0" }}>
          {loading && (
            <div style={{ padding: "16px", fontSize: 11, color: "#444", textAlign: "center" }}>
              Loading...
            </div>
          )}

          {!loading && songs.length === 0 && (
            <div
              style={{
                padding: "24px 16px",
                fontSize: 11,
                color: "#333",
                textAlign: "center",
                lineHeight: 1.6,
              }}
            >
              No saved songs yet.
              <br />
              Transcribe a song and hit Save.
            </div>
          )}

          {songs.map((song) => {
            const isActive = song.id === activeSongId;
            return (
              <div
                key={song.id}
                onClick={() => onLoad(song)}
                style={{
                  padding: "9px 14px",
                  cursor: "pointer",
                  background: isActive
                    ? "rgba(68,170,255,0.1)"
                    : "transparent",
                  borderLeft: `2px solid ${isActive ? "#4af" : "transparent"}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                  transition: "background 0.1s",
                }}
                onMouseEnter={(e) => {
                  if (!isActive)
                    (e.currentTarget as HTMLDivElement).style.background =
                      "rgba(255,255,255,0.04)";
                }}
                onMouseLeave={(e) => {
                  if (!isActive)
                    (e.currentTarget as HTMLDivElement).style.background =
                      "transparent";
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    justifyContent: "space-between",
                    gap: 6,
                  }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      color: isActive ? "#4af" : "#bbb",
                      fontWeight: isActive ? 600 : 400,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      flex: 1,
                    }}
                    title={song.title}
                  >
                    {song.title}
                  </div>
                  <button
                    onClick={(e) => handleDelete(e, song.id)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "#333",
                      fontSize: 13,
                      cursor: "pointer",
                      padding: 0,
                      lineHeight: 1,
                      flexShrink: 0,
                    }}
                    onMouseEnter={(e) =>
                      ((e.currentTarget as HTMLButtonElement).style.color = "#f55")
                    }
                    onMouseLeave={(e) =>
                      ((e.currentTarget as HTMLButtonElement).style.color = "#333")
                    }
                    title="Delete"
                  >
                    ×
                  </button>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <span
                    style={{
                      fontSize: 9,
                      color: "#444",
                      background: "rgba(255,255,255,0.04)",
                      border: "1px solid rgba(255,255,255,0.06)",
                      borderRadius: 3,
                      padding: "1px 5px",
                      letterSpacing: 0.5,
                    }}
                  >
                    {song.sourceType === "youtube" ? "YT" : "FILE"}
                  </span>
                  <span style={{ fontSize: 10, color: "#444" }}>
                    {formatDuration(song.duration)}
                  </span>
                  <span style={{ fontSize: 10, color: "#333", marginLeft: "auto" }}>
                    {formatDate(song.savedAt)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
