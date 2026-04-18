import { useState, useEffect, useRef } from "react";
import {
  EventsOn,
  Quit,
  WindowGetPosition,
  WindowSetPosition,
  WindowSetSize,
} from "../wailsjs/runtime/runtime";
import { GetMidiPorts, SelectPort, GetCurrentPortIndex } from "../wailsjs/go/main/App";
import { TabBar } from "./components/TabBar";
import { MidiTab, detectChord } from "./components/MidiTab";
import { TranscriptionTab } from "./components/TranscriptionTab";

const HISTORY_MAX = 8;
const CHORD_HOLD_MS = 200;

export default function App() {
  const [activeTab, setActiveTab] = useState<"midi" | "transcription">("midi");
  const [activeSongId, setActiveSongId] = useState<string>("");
  const [activeNotes, setActiveNotes] = useState<number[]>([]);
  const [midiStatus, setMidiStatus] = useState<string>("Searching...");
  const [history, setHistory] = useState<string[]>([]);
  const [ports, setPorts] = useState<string[]>([]);
  const [selectedPort, setSelectedPort] = useState<number>(-1);
  const [showPortPicker, setShowPortPicker] = useState(false);
  const historyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const displayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragRef = useRef<{
    startMouseX: number;
    startMouseY: number;
    startWinX: number;
    startWinY: number;
  } | null>(null);
  const [displayedChord, setDisplayedChord] = useState<string>("—");

  function handleTabChange(tab: "midi" | "transcription") {
    setActiveTab(tab);
    WindowSetSize(900, tab === "transcription" ? 680 : 420);
  }

  function handleDragMouseDown(e: React.MouseEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const startMouseX = e.screenX;
    const startMouseY = e.screenY;
    WindowGetPosition().then((pos) => {
      dragRef.current = {
        startMouseX,
        startMouseY,
        startWinX: pos.x,
        startWinY: pos.y,
      };
    });
    function onMove(ev: MouseEvent) {
      if (!dragRef.current) return;
      WindowSetPosition(
        dragRef.current.startWinX + ev.screenX - dragRef.current.startMouseX,
        dragRef.current.startWinY + ev.screenY - dragRef.current.startMouseY,
      );
    }
    function onUp() {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  useEffect(() => {
    EventsOn("midi_data", (notes: number[]) =>
      setActiveNotes(Array.isArray(notes) ? notes : []),
    );
    EventsOn("midi_status", (status: string) => {
      setMidiStatus(status);
      GetMidiPorts().then((p) => {
        setPorts(p ?? []);
        GetCurrentPortIndex().then((idx) => setSelectedPort(idx));
      });
    });
  }, []);

  const chord = detectChord(activeNotes);

  useEffect(() => {
    if (displayTimerRef.current) clearTimeout(displayTimerRef.current);
    displayTimerRef.current = setTimeout(() => {
      setDisplayedChord(chord);
    }, 50);
    return () => {
      if (displayTimerRef.current) clearTimeout(displayTimerRef.current);
    };
  }, [chord]);

  useEffect(() => {
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current);
    if (chord !== "—" && chord !== "?") {
      historyTimerRef.current = setTimeout(() => {
        setHistory((prev) => {
          if (prev[0] === chord) return prev;
          return [chord, ...prev].slice(0, HISTORY_MAX);
        });
      }, CHORD_HOLD_MS);
    }
    return () => {
      if (historyTimerRef.current) clearTimeout(historyTimerRef.current);
    };
  }, [chord]);

  const connected = midiStatus.startsWith("Connected");

  function handlePortSelect(index: number) {
    setSelectedPort(index);
    setShowPortPicker(false);
    SelectPort(index);
  }

  const statusLabel = midiStatus.replace(/^Connected: /, "");

  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        background: "transparent",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 12,
        boxSizing: "border-box",
      }}
    >
      {/* Frosted glass card */}
      <div
        style={
          {
            width: "100%",
            height: "100%",
            background: "rgba(10, 10, 10, 0.88)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            borderRadius: 16,
            border: "1px solid rgba(255,255,255,0.08)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            color: "white",
            userSelect: "none",
            fontFamily: "'Nunito', sans-serif",
            position: "relative",
          } as React.CSSProperties
        }
      >
        {/* Title bar / drag region */}
        <div
          onMouseDown={handleDragMouseDown}
          style={
            {
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 16px 8px",
              borderBottom: "1px solid rgba(255,255,255,0.06)",
              cursor: "grab",
              userSelect: "none",
              WebkitUserSelect: "none",
            } as React.CSSProperties
          }
        >
          <span style={{ fontSize: 11, letterSpacing: 3, color: "#555" }}>
            CHORD DETECTOR
          </span>

          <div
            style={
              {
                display: "flex",
                alignItems: "center",
                gap: 10,
                "--wails-draggable": "no-drag",
              } as React.CSSProperties
            }
          >
            {/* Tab switcher */}
            <TabBar activeTab={activeTab} onTabChange={handleTabChange} />

            {/* MIDI port selector button */}
            <button
              onClick={() => {
                GetMidiPorts().then((p) => {
                  setPorts(p ?? []);
                  setShowPortPicker((v) => !v);
                });
              }}
              title="Select MIDI input"
              style={{
                background: "none",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 4,
                color: connected ? "#4af" : "#555",
                fontSize: 10,
                cursor: "pointer",
                padding: "2px 7px",
                maxWidth: 160,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {connected ? "● " : "○ "}
              {statusLabel}
            </button>

            {/* Close */}
            <button
              onClick={Quit}
              style={{
                background: "none",
                border: "none",
                color: "#555",
                fontSize: 18,
                lineHeight: 1,
                cursor: "pointer",
                padding: "0 2px",
                transition: "color 0.15s",
              }}
              onMouseEnter={(e) =>
                ((e.target as HTMLButtonElement).style.color = "#f55")
              }
              onMouseLeave={(e) =>
                ((e.target as HTMLButtonElement).style.color = "#555")
              }
            >
              ×
            </button>
          </div>
        </div>

        {/* Port picker dropdown */}
        {showPortPicker && (
          <div
            style={
              {
                position: "absolute",
                top: 40,
                right: 40,
                background: "rgba(20,20,20,0.97)",
                border: "1px solid rgba(255,255,255,0.12)",
                borderRadius: 8,
                zIndex: 100,
                minWidth: 200,
                overflow: "hidden",
                boxShadow: "0 8px 32px rgba(0,0,0,0.6)",
                "--wails-draggable": "no-drag",
              } as React.CSSProperties
            }
          >
            <div
              style={{
                padding: "8px 12px 4px",
                fontSize: 10,
                color: "#555",
                letterSpacing: 2,
              }}
            >
              SELECT MIDI INPUT
            </div>
            {ports.length === 0 ? (
              <div style={{ padding: "8px 12px", fontSize: 12, color: "#555" }}>
                No MIDI ports found
              </div>
            ) : (
              ports.map((name, i) => (
                <div
                  key={i}
                  onClick={() => handlePortSelect(i)}
                  style={{
                    padding: "8px 12px",
                    fontSize: 12,
                    cursor: "pointer",
                    color: selectedPort === i ? "#4af" : "#ccc",
                    background:
                      selectedPort === i
                        ? "rgba(68,170,255,0.1)"
                        : "transparent",
                    borderTop: "1px solid rgba(255,255,255,0.04)",
                  }}
                  onMouseEnter={(e) =>
                    ((e.currentTarget as HTMLDivElement).style.background =
                      "rgba(255,255,255,0.07)")
                  }
                  onMouseLeave={(e) =>
                    ((e.currentTarget as HTMLDivElement).style.background =
                      selectedPort === i
                        ? "rgba(68,170,255,0.1)"
                        : "transparent")
                  }
                >
                  {selectedPort === i ? "✓ " : "  "}
                  {name}
                </div>
              ))
            )}
          </div>
        )}

        {/* Tab content */}
        {activeTab === "midi" ? (
          <MidiTab
            activeNotes={activeNotes}
            displayedChord={displayedChord}
            history={history}
          />
        ) : (
          <TranscriptionTab
            activeSongId={activeSongId}
            onSongSaved={setActiveSongId}
          />
        )}
      </div>
    </div>
  );
}
