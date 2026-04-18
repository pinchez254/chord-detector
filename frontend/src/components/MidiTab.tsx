import { Chord, Note, Interval } from "tonal";

const PIANO_START = 21;
const PIANO_END = 108;
const BLACK_KEY_OFFSETS = new Set([1, 3, 6, 8, 10]);

const INTERVAL_NAMES: Record<string, string> = {
  "1P": "Unison",
  "2m": "Minor 2nd",
  "2M": "Major 2nd",
  "3m": "Minor 3rd",
  "3M": "Major 3rd",
  "4P": "Perfect 4th",
  "4A": "Tritone",
  "5d": "Tritone",
  "5P": "Perfect 5th",
  "6m": "Minor 6th",
  "6M": "Major 6th",
  "7m": "Minor 7th",
  "7M": "Major 7th",
  "8P": "Octave",
};

function isBlackKey(midi: number): boolean {
  return BLACK_KEY_OFFSETS.has(midi % 12);
}

function PianoKey({ midi, pressed }: { midi: number; pressed: boolean }) {
  const black = isBlackKey(midi);
  return (
    <div
      style={{
        position: black ? "absolute" : "relative",
        width: black ? 8 : 14,
        height: black ? 56 : 90,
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
        marginLeft: black ? -4 : 0,
        marginRight: black ? -4 : 0,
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
              style={{ position: "absolute", left: 14 - 4, top: 0, zIndex: 2 }}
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

export function detectChord(midiNotes: number[]): string {
  if (!Array.isArray(midiNotes) || midiNotes.length === 0) return "—";
  const sorted = [...midiNotes].sort((a, b) => a - b);

  if (sorted.length === 1) {
    return Note.fromMidi(sorted[0]);
  }

  if (sorted.length === 2) {
    const note1Full = Note.fromMidi(sorted[0]);
    const note2Full = Note.fromMidi(sorted[1]);
    const intervalCode = Interval.distance(note1Full, note2Full);
    const intervalName = INTERVAL_NAMES[intervalCode] || intervalCode;
    const note1PitchClass = Note.pitchClass(note1Full);
    return `${note1PitchClass} ${intervalName}`;
  }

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

interface MidiTabProps {
  activeNotes: number[];
  displayedChord: string;
  history: string[];
}

export function MidiTab({ activeNotes, displayedChord, history }: MidiTabProps) {
  return (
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
  );
}
