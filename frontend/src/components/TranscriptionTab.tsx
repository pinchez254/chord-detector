import { useState, useEffect, useRef } from "react";
import { EventsOn } from "../../wailsjs/runtime/runtime";
import {
  StartTranscription,
  GetTranscriptionStatus,
  CancelTranscription,
  GetAudioServerPort,
} from "../../wailsjs/go/main/App";
import { TranscriptionJob } from "../types/transcription";
import { AudioUpload } from "./AudioUpload";
import { YoutubeInput } from "./YoutubeInput";
import { JobStatusBar } from "./JobStatusBar";
import { Waveform } from "./Waveform";
import { ChordTimeline } from "./ChordTimeline";

type InputMode = "file" | "youtube";

export function TranscriptionTab() {
  const [inputMode, setInputMode] = useState<InputMode>("file");
  const [jobId, setJobId] = useState<string | null>(null);
  const [job, setJob] = useState<TranscriptionJob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string>("");
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(0);
  const wsSeekRef = useRef<((t: number) => void) | null>(null);

  // Listen for job status events
  useEffect(() => {
    EventsOn("transcription_update", async (id: string) => {
      if (!jobId && !id) return;
      const targetId = id || jobId;
      if (!targetId) return;
      try {
        const updated = await GetTranscriptionStatus(targetId);
        setJob(updated as TranscriptionJob);
        if (updated.status === "done") {
          const port = await GetAudioServerPort();
          setAudioUrl(`http://127.0.0.1:${port}/audio/${targetId}.wav`);
        }
      } catch (_) {}
    });
  }, [jobId]);

  async function startJob(sourceType: InputMode, source: string) {
    setJob(null);
    setAudioUrl("");
    setCurrentTime(0);
    setTotalDuration(0);
    try {
      const id = await StartTranscription(sourceType, source);
      setJobId(id);
      const initial = await GetTranscriptionStatus(id);
      setJob(initial as TranscriptionJob);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setJob({
        id: "",
        status: "failed",
        progress: 0,
        error: msg,
        createdAt: new Date().toISOString(),
      });
    }
  }

  async function handleCancel() {
    if (!jobId) return;
    await CancelTranscription(jobId).catch(() => {});
    setJob((prev) =>
      prev ? { ...prev, status: "failed", error: "Cancelled" } : prev,
    );
  }

  const isProcessing =
    job !== null &&
    ["pending", "downloading", "converting", "analyzing"].includes(job.status);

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
          "--wails-draggable": "no-drag",
        } as React.CSSProperties
      }
    >
      {/* Input mode toggle */}
      <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
        {(["file", "youtube"] as InputMode[]).map((mode) => (
          <button
            key={mode}
            onClick={() => setInputMode(mode)}
            disabled={isProcessing}
            style={{
              background:
                inputMode === mode ? "rgba(255,255,255,0.07)" : "none",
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
      </div>

      {/* Input area */}
      <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        {inputMode === "file" ? (
          <AudioUpload
            disabled={isProcessing}
            onFile={(path) => startJob("file", path)}
          />
        ) : (
          <YoutubeInput
            disabled={isProcessing}
            onSubmit={(url) => startJob("youtube", url)}
          />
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
        <div
          style={{
            background: "rgba(255,255,255,0.02)",
            borderRadius: 8,
            padding: "10px 12px",
            border: "1px solid rgba(255,255,255,0.05)",
          }}
        >
          <Waveform
            audioUrl={audioUrl}
            onTimeUpdate={setCurrentTime}
            onDuration={setTotalDuration}
            onSeekReady={(fn) => { wsSeekRef.current = fn; }}
          />
        </div>
      )}

      {/* Chord timeline */}
      {job?.chords && job.chords.length > 0 && (
        <div
          style={{
            background: "rgba(255,255,255,0.02)",
            borderRadius: 8,
            padding: "8px 12px",
            border: "1px solid rgba(255,255,255,0.05)",
          }}
        >
          <div
            style={{
              fontSize: 10,
              color: "#444",
              letterSpacing: 1.5,
              marginBottom: 4,
            }}
          >
            CHORDS
          </div>
          <ChordTimeline
            chords={job.chords}
            currentTime={currentTime}
            totalDuration={totalDuration}
            onSeek={(t) => wsSeekRef.current?.(t)}
          />
        </div>
      )}

      {/* Empty state */}
      {!job && (
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "column",
            gap: 8,
            opacity: 0.35,
          }}
        >
          <div style={{ fontSize: 28 }}>♪</div>
          <div style={{ fontSize: 11, color: "#555", letterSpacing: 1 }}>
            upload audio or paste a YouTube link
          </div>
        </div>
      )}
    </div>
  );
}
