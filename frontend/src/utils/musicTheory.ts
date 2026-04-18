import { ChordEvent } from "../types/transcription";

const NOTE_TO_SEMI: Record<string, number> = {
  C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5,
  "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11,
  Db: 1, Eb: 3, Gb: 6, Ab: 8, Bb: 10,
};

const SEMI_TO_NOTE = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// [scale-degree offset, quality: M=major m=minor d=dim]
const MAJOR_SCALE = [
  { deg: 0, q: "M" }, { deg: 2, q: "m" }, { deg: 4, q: "m" },
  { deg: 5, q: "M" }, { deg: 7, q: "M" }, { deg: 9, q: "m" },
  { deg: 11, q: "d" },
];
const MINOR_SCALE = [
  { deg: 0, q: "m" }, { deg: 2, q: "d" }, { deg: 3, q: "M" },
  { deg: 5, q: "m" }, { deg: 7, q: "m" }, { deg: 8, q: "M" },
  { deg: 10, q: "M" },
];

const MAJOR_ROMANS = ["I", "ii", "iii", "IV", "V", "vi", "vii°"];
const MINOR_ROMANS = ["i", "ii°", "III", "iv", "v", "VI", "VII"];

// Flat-degree labels for common chromatic chords
const CHROMATIC_LABELS: Record<number, string> = {
  1: "♭II", 3: "♭III", 6: "♭V", 8: "♭VI", 10: "♭VII",
};

export interface KeyInfo {
  key: string;
  isMinor: boolean;
  label: string; // e.g. "C Major" or "A Minor"
}

function parseChord(chord: string): { root: number; isMinor: boolean } | null {
  if (!chord || chord === "N") return null;
  const isMinor = chord.endsWith("m");
  const rootStr = isMinor ? chord.slice(0, -1) : chord;
  const root = NOTE_TO_SEMI[rootStr];
  if (root === undefined) return null;
  return { root, isMinor };
}

export function detectKey(chords: ChordEvent[]): KeyInfo | null {
  if (!chords || chords.length === 0) return null;

  let bestScore = -1;
  let bestRoot = 0;
  let bestIsMinor = false;

  for (let root = 0; root < 12; root++) {
    for (const isMinor of [false, true]) {
      const scale = isMinor ? MINOR_SCALE : MAJOR_SCALE;
      let score = 0;

      for (const chord of chords) {
        const parsed = parseChord(chord.chord);
        if (!parsed) continue;
        const interval = (parsed.root - root + 12) % 12;
        const degree = scale.find((s) => s.deg === interval);
        if (degree) {
          const qualityMatch =
            (degree.q === "M" && !parsed.isMinor) ||
            (degree.q === "m" && parsed.isMinor) ||
            (degree.q === "d" && parsed.isMinor);
          score += chord.duration * (qualityMatch ? 1.0 : 0.6);
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestRoot = root;
        bestIsMinor = isMinor;
      }
    }
  }

  const key = SEMI_TO_NOTE[bestRoot];
  return {
    key,
    isMinor: bestIsMinor,
    label: `${key} ${bestIsMinor ? "Minor" : "Major"}`,
  };
}

export function toRomanNumeral(chord: string, keyInfo: KeyInfo): string {
  const parsed = parseChord(chord);
  if (!parsed) return "—";

  const keyRootSemi = NOTE_TO_SEMI[keyInfo.key];
  if (keyRootSemi === undefined) return "?";

  const interval = (parsed.root - keyRootSemi + 12) % 12;
  const scale = keyInfo.isMinor ? MINOR_SCALE : MAJOR_SCALE;
  const romans = keyInfo.isMinor ? MINOR_ROMANS : MAJOR_ROMANS;

  const degIdx = scale.findIndex((s) => s.deg === interval);
  if (degIdx !== -1) {
    const expected = scale[degIdx].q;
    const roman = romans[degIdx];
    // Borrowed chord: flip case to signal quality mismatch
    if (expected === "M" && parsed.isMinor) return roman.toLowerCase();
    if (expected === "m" && !parsed.isMinor) return roman.toUpperCase();
    return roman;
  }

  // Non-diatonic: use flat-degree label
  const label = CHROMATIC_LABELS[interval];
  if (label) return parsed.isMinor ? label.toLowerCase() + "m" : label;
  return chord;
}
