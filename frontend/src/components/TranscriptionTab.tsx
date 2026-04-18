import { useState, useEffect, useRef, useMemo } from "react";
import { EventsOn } from "../../wailsjs/runtime/runtime";
import {
  StartTranscription,
  GetTranscriptionStatus,
  CancelTranscription,
  GetAudioServerPort,
  SaveTranscription,
  GetLastSongID,
  GetSong,
  SetLastSongID,
} from "../../wailsjs/go/main/App";
import { TranscriptionJob, SavedSong } from "../types/transcription";
import { detectKey, toRomanNumeral, KeyInfo } from "../utils/musicTheory";
import { AudioUpload } from "./AudioUpload";
import { YoutubeInput } from "./YoutubeInput";
import { JobStatusBar } from "./JobStatusBar";
import { Waveform } from "./Waveform";
import { ChordTimeline } from "./ChordTimeline";
import { LibraryDrawer } from "./LibraryDrawer";

type InputMode = "file" | "youtube";

interface TranscriptionTabProps {
  activeSongId: string;
  onSongSaved: (songId: string) => void;
}

export function TranscriptionTab({ activeSongId, onSongSaved }: TranscriptionTabProps) {
  const [inputMode, setInputMode] = useState<InputMode>("file");
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<TranscriptionJob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string>("");
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(0);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [showLibrary, setShowLibrary] = useState(false);
  const wsSeekRef = useRef<((t: number) => void) | null>(null);

  // Key + Roman numeral
  const keyInfo: KeyInfo | null = useMemo(
    () => (job?.chords ? detectKey(job.chords) : null),
    [job?.chords],
  );

  const currentChord = useMemo(() => {
    if (!job?.chords || job.chords.length === 0) return null;
    const idx = [...job.chords].reverse().findIndex((c) => currentTime >= c.timestamp);
    return idx === -1 ? null : job.chords[job.chords.length - 1 - idx];
  }, [job?.chords, currentTime]);

  const romanNumeral = useMemo(
    () => (currentChord && keyInfo ? toRomanNumeral(currentChord.chord, keyInfo) : "—"),
    [currentChord, keyInfo],
  );

  // Restore last song on mount
  useEffect(() => {
    GetLastSongID().then(async (id: string) => {
      if (!id) return;
      try {
        const song = await GetSong(id);
        if (song) loadSavedSong(song as SavedSong);
      } catch (_) {}
    });
  }, []);

  // Listen for job status events
  useEffect(() => {
    const off = EventsOn("transcription_update", async (id: string) => {
      const targetId = id || jobId;
      if (!targetId) return;
      try {
        const updated = await GetTranscriptionStatus(targetId);
        setJob(updated as TranscriptionJob);
        if (updated.status === "done") {
          const port = await GetAudioServerPort();
          setAudioUrl(`http://127.0.0.1:${port}/audio/${targetId}.wav`);
          setSaveState("idle");
        }
      } catch (_) {}
    });
    return () => { if (typeof off === "function") off(); };
  }, [jobId]);

  async function startJob(sourceType: InputMode, source: string) {
    setJob(null);
    setAudioUrl("");
    setCurrentTime(0);
    setTotalDuration(0);
    setSaveState("idle");
    try {
      const id = await StartTranscription(sourceType, source);
      setJobId(id);
      const initial = await GetTranscriptionStatus(id);
      setJob(initial as TranscriptionJob);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setJob({ id: "", status: "failed", progress: 0, error: msg, createdAt: new Date().toISOString() });
    }
  }

  async function handleSave() {
    if (!jobId || saveState !== "idle") return;
    setSaveState("saving");
    try {
      const song = await SaveTranscription(jobId);
      if (song) {
        setSaveState("saved");
        onSongSaved((song as SavedSong).id);
      }
    } catch (_) {
      setSaveState("idle");
    }
  }

  function loadSavedSong(song: SavedSong) {
    setJobId(null);
    setAudioUrl("");
    setCurrentTime(0);
    setTotalDuration(0);
    setSaveState("saved"); // already saved
    setJob({
      id: song.id,
      status: "done",
      progress: 100,
      chords: song.chords,
      createdAt: song.savedAt,
      title: song.title,
      source: song.source,
      sourceType: song.sourceType,
      duration: song.duration,
    });
    // Audio URL is built after we know the port
    GetAudioServerPort().then((port: number) => {
      setAudioUrl(`http://127.0.0.1:${port}/library/${song.id}.wav`);
    });
    SetLastSongID(song.id);
    setShowLibrary(false);
  }

  async function handleCancel() {
    if (!jobId) return;
    await CancelTranscription(jobId).catch(() => {});
    setJob((prev) => prev ? { ...prev, status: "failed", error: "Cancelled" } : prev);
  }

  const isProcessing = job !== null &&
    ["pending", "downloading", "converting", "analyzing"].includes(job.status);

  const showAnalysis = job?.chords && job.chords.length > 0;
  const isDone = job?.status === "done";
  const isLibrarySong = isDone && job?.id === activeSongId;

  return (
    <div
      style={
        {
          flex: 1,
          display: "flex",
          flexDirection: "column",
          padding: "10px 16px 12px",
          gap: 10,
          overflowY: "auto",
          position: "relative",
          "--wails-draggable": "no-drag",
        } as React.CSSProperties
      }
    >
      {/* Top row: input toggle + library button */}
      <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
        {(["file", "youtube"] as InputMode[]).map((mode) => (
          <button
            key={mode}
            onClick={() => setInputMode(mode)}
            disabled={isProcessing}
            style={{
              background: inputMode === mode ? "rgba(255,255,255,0.07)" : "none",
              border: `1px solid ${inputMode === mode ? "rgba(255,255,255,0.15)" : "rgba(255,255,255,0.06)"}`,
              borderRadius: 4,
              color: inputMode === mode ? "#ccc" : "#444",
              fontSize: 10,
              cursor: isProcessing ? "default" : "pointer",
              padding: "2px 10px",
              letterSpacing: 1,
            }}
          >
            {mode === "file" ? "FILE" : "YOUTUBE"}
          </button>
        ))}

        <div style={{ flex: 1 }} />

        {/* Library toggle */}
        <button
          onClick={() => setShowLibrary((v) => !v)}
          style={{
            background: showLibrary ? "rgba(68,170,255,0.12)" : "none",
            border: `1px solid ${showLibrary ? "rgba(68,170,255,0.3)" : "rgba(255,255,255,0.08)"}`,
            borderRadius: 4,
            color: showLibrary ? "#4af" : "#555",
            fontSize: 10,
            cursor: "pointer",
            padding: "2px 9px",
            letterSpacing: 1,
          }}
        >
          ≡ LIBRARY
        </button>
      </div>

      {/* Input area */}
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        {inputMode === "file" ? (
          <AudioUpload disabled={isProcessing} onFile={(path) => startJob("file", path)} />
        ) : (
          <YoutubeInput disabled={isProcessing} onSubmit={(url) => startJob("youtube", url)} />
        )}
      </div>

      {/* Status bar */}
      {job && (
        <JobStatusBar
          status={job.status}
          error={job.error}
          progress={job.progress}
          onCancel={isProcessing ? handleCancel : undefined}
        />
      )}

      {/* Waveform */}
      {audioUrl && (
        <div style={{ background: "rgba(255,255,255,0.02)", borderRadius: 8, padding: "10px 12px", border: "1px solid rgba(255,255,255,0.05)" }}>
          <Waveform
            audioUrl={audioUrl}
            onTimeUpdate={setCurrentTime}
            onDuration={setTotalDuration}
            onSeekReady={(fn) => { wsSeekRef.current = fn; }}
          />
        </div>
      )}

      {/* Key + Roman numeral */}
      {showAnalysis && keyInfo && (
        <div style={{ display: "flex", gap: 10, alignItems: "stretch" }}>
          {/* Key */}
          <div style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: "10px 16px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minWidth: 90, gap: 2 }}>
            <div style={{ fontSize: 9, color: "#444", letterSpacing: 2 }}>KEY</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: "#ccc", lineHeight: 1.1, letterSpacing: -0.5 }}>
              {keyInfo.key}
            </div>
            <div style={{ fontSize: 10, color: "#555" }}>
              {keyInfo.isMinor ? "Minor" : "Major"}
            </div>
          </div>

          {/* Roman numeral */}
          <div style={{ flex: 1, background: "rgba(68,170,255,0.05)", border: "1px solid rgba(68,170,255,0.12)", borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "8px 12px", gap: 2 }}>
            <div style={{ fontSize: 9, color: "#3a7aaa", letterSpacing: 2 }}>CHORD</div>
            <div style={{ fontSize: 64, fontWeight: 800, color: romanNumeral === "—" ? "#222" : "#4af", lineHeight: 1, letterSpacing: -2, transition: "color 0.1s" }}>
              {romanNumeral}
            </div>
            {currentChord && currentChord.chord !== "N" && (
              <div style={{ fontSize: 11, color: "#2a5a7a" }}>{currentChord.chord}</div>
            )}
          </div>

          {/* Save button */}
          {isDone && !isLibrarySong && (
            <button
              onClick={handleSave}
              disabled={saveState !== "idle"}
              style={{
                background: saveState === "saved" ? "rgba(80,220,120,0.12)" : "rgba(255,255,255,0.04)",
                border: `1px solid ${saveState === "saved" ? "rgba(80,220,120,0.3)" : "rgba(255,255,255,0.1)"}`,
                borderRadius: 8,
                color: saveState === "saved" ? "#5d8" : saveState === "saving" ? "#555" : "#888",
                fontSize: 11,
                cursor: saveState === "idle" ? "pointer" : "default",
                padding: "0 14px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 3,
                minWidth: 56,
                transition: "all 0.15s",
              }}
            >
              <span style={{ fontSize: 18, lineHeight: 1 }}>
                {saveState === "saved" ? "✓" : saveState === "saving" ? "…" : "↓"}
              </span>
              <span style={{ fontSize: 9, letterSpacing: 1 }}>
                {saveState === "saved" ? "SAVED" : "SAVE"}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Chord timeline */}
      {showAnalysis && (
        <div style={{ background: "rgba(255,255,255,0.02)", borderRadius: 8, padding: "8px 12px", border: "1px solid rgba(255,255,255,0.05)" }}>
          <div style={{ fontSize: 10, color: "#444", letterSpacing: 1.5, marginBottom: 4 }}>
            CHORDS
          </div>
          <ChordTimeline
            chords={job!.chords!}
            currentTime={currentTime}
            totalDuration={totalDuration}
            onSeek={(t) => wsSeekRef.current?.(t)}
          />
        </div>
      )}

      {/* Empty state */}
      {!job && (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 8, opacity: 0.35 }}>
          <div style={{ fontSize: 28 }}>♪</div>
          <div style={{ fontSize: 11, color: "#555", letterSpacing: 1 }}>
            upload audio or paste a YouTube link
          </div>
        </div>
      )}

      {/* Library drawer */}
      <LibraryDrawer
        open={showLibrary}
        onClose={() => setShowLibrary(false)}
        onLoad={loadSavedSong}
        activeSongId={activeSongId}
      />
    </div>
  );
}
