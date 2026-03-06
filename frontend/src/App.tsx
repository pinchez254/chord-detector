import { useState, useEffect, useRef } from "react";
import { Chord, Note } from "tonal";
import {
  EventsOn,
  Quit,
  WindowGetPosition,
  WindowSetPosition,
} from "../wailsjs/runtime/runtime";
import { GetMidiPorts, SelectPort } from "../wailsjs/go/main/App";

// Two octaves: C3 (MIDI 48) through B4 (MIDI 71)
const PIANO_START = 48;
const PIANO_END = 71;
const HISTORY_MAX = 8;
const CHORD_HOLD_MS = 200;

const BLACK_KEY_OFFSETS = new Set([1, 3, 6, 8, 10]);

function isBlackKey(midi: number): boolean {
  return BLACK_KEY_OFFSETS.has(midi % 12);
}

function PianoKey({ midi, pressed }: { midi: number; pressed: boolean }) {
  const black = isBlackKey(midi);
  return (
    <div
      style={{
        position: black ? "absolute" : "relative",
        width: black ? 22 : 34,
        height: black ? 64 : 110,
        backgroundColor: pressed ? "#4af" : black ? "#1a1a1a" : "#e8e8e8",
        border: `1px solid ${black ? "#444" : "#999"}`,
        borderRadius: "0 0 5px 5px",
        zIndex: black ? 2 : 1,
        cursor: "default",
        boxShadow: pressed
          ? "0 0 10px #4af"
          : black
            ? "none"
            : "inset 0 -3px 5px rgba(0,0,0,0.1)",
        transition: "background-color 0.05s, box-shadow 0.05s",
        marginLeft: black ? -11 : 0,
        marginRight: black ? -11 : 0,
      }}
    />
  );
}

function Piano({ activeNotes }: { activeNotes: number[] }) {
  const pressed = new Set(activeNotes);
  const keys: JSX.Element[] = [];

  for (let midi = PIANO_START; midi <= PIANO_END; midi++) {
    if (!isBlackKey(midi)) {
      const nextMidi = midi + 1;
      const hasBlackRight = nextMidi <= PIANO_END && isBlackKey(nextMidi);
      keys.push(
        <div
          key={midi}
          style={{ position: "relative", display: "flex", flexShrink: 0 }}
        >
          <PianoKey midi={midi} pressed={pressed.has(midi)} />
          {hasBlackRight && (
            <div
              style={{ position: "absolute", left: 34 - 11, top: 0, zIndex: 2 }}
            >
              <PianoKey midi={nextMidi} pressed={pressed.has(nextMidi)} />
            </div>
          )}
        </div>,
      );
    }
  }

  return (
    <div
      style={
        {
          display: "flex",
          justifyContent: "center",
          padding: "0 16px",
          marginTop: 16,
          overflowX: "auto",
          "--wails-draggable": "no-drag",
        } as React.CSSProperties
      }
    >
      <div style={{ display: "flex", position: "relative" }}>{keys}</div>
    </div>
  );
}

function detectChord(midiNotes: number[]): string {
  if (!Array.isArray(midiNotes) || midiNotes.length < 2) return "—";
  const sorted = [...midiNotes].sort((a, b) => a - b);
  const pitchClasses = sorted.map((n) => Note.pitchClass(Note.fromMidi(n)));
  const results = Chord.detect(pitchClasses);
  if (results.length === 0) return "?";
  const chordName = results[0];
  const bassNote = Note.pitchClass(Note.fromMidi(sorted[0]));
  const chordRoot = Chord.get(chordName).root ?? "";
  if (chordRoot && bassNote !== chordRoot) {
    return `${chordName}/${bassNote}`;
  }
  return chordName;
}

export default function App() {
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
      // Refresh port list whenever status changes
      GetMidiPorts().then((p) => setPorts(p ?? []));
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

  // Strip "Connected: " prefix for compact display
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

        {/* Main content */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "8px 0 0",
          }}
        >
          {/* Chord name */}
          <div
            style={{
              fontSize:
                displayedChord !== "—" && displayedChord !== "?" ? 68 : 44,
              fontWeight: 700,
              letterSpacing: -1,
              color:
                displayedChord !== "—" && displayedChord !== "?"
                  ? "#fff"
                  : "#2a2a2a",
              minHeight: 84,
              display: "flex",
              alignItems: "center",
              transition: "font-size 0.1s, color 0.1s",
              textAlign: "center",
              padding: "0 16px",
            }}
          >
            {displayedChord}
          </div>

          <div style={{ fontSize: 12, color: "#444", marginTop: 2 }}>
            {activeNotes.length > 0
              ? `${activeNotes.length} note${activeNotes.length > 1 ? "s" : ""} held`
              : "play a chord"}
          </div>

          <Piano activeNotes={activeNotes} />

          {/* History strip */}
          <div
            style={
              {
                display: "flex",
                gap: 6,
                padding: "10px 16px 6px",
                overflowX: "auto",
                width: "100%",
                boxSizing: "border-box",
                "--wails-draggable": "no-drag",
                minHeight: 36,
                alignItems: "center",
              } as React.CSSProperties
            }
          >
            {history.length === 0 ? (
              <span style={{ fontSize: 11, color: "#333" }}>
                history will appear here
              </span>
            ) : (
              history.map((c, i) => (
                <span
                  key={i}
                  style={{
                    fontSize: 11,
                    padding: "3px 8px",
                    borderRadius: 20,
                    background:
                      i === 0
                        ? "rgba(68,170,255,0.18)"
                        : "rgba(255,255,255,0.05)",
                    color: i === 0 ? "#4af" : "#555",
                    border: `1px solid ${i === 0 ? "rgba(68,170,255,0.3)" : "rgba(255,255,255,0.06)"}`,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  {c}
                </span>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
