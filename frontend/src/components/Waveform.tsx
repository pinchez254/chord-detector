import { useEffect, useRef, useState } from "react";
import WaveSurfer from "wavesurfer.js";

interface WaveformProps {
  audioUrl: string;
  onTimeUpdate: (time: number) => void;
  onDuration: (duration: number) => void;
  onSeekReady?: (seek: (time: number) => void) => void;
}

export function Waveform({ audioUrl, onTimeUpdate, onDuration, onSeekReady }: WaveformProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!containerRef.current || !audioUrl) return;

    setLoading(true);
    setPlaying(false);

    const ws = WaveSurfer.create({
      container: containerRef.current,
      waveColor: "rgba(68,170,255,0.35)",
      progressColor: "rgba(68,170,255,0.8)",
      cursorColor: "rgba(255,255,255,0.5)",
      height: 72,
      barWidth: 2,
      barGap: 1,
      normalize: true,
      interact: true,
    });

    ws.load(audioUrl);

    ws.on("ready", () => {
      setLoading(false);
      onDuration(ws.getDuration());
      onSeekReady?.((time: number) => ws.setTime(time));
    });

    ws.on("timeupdate", (time: number) => {
      onTimeUpdate(time);
    });

    ws.on("play", () => setPlaying(true));
    ws.on("pause", () => setPlaying(false));
    ws.on("finish", () => setPlaying(false));

    wsRef.current = ws;

    return () => {
      ws.destroy();
      wsRef.current = null;
    };
  }, [audioUrl]);

  function togglePlay() {
    wsRef.current?.playPause();
  }

  return (
    <div
      style={
        {
          display: "flex",
          flexDirection: "column",
          gap: 8,
          "--wails-draggable": "no-drag",
        } as React.CSSProperties
      }
    >
      {/* Waveform canvas */}
      <div
        ref={containerRef}
        style={{
          width: "100%",
          borderRadius: 6,
          overflow: "hidden",
          background: "rgba(255,255,255,0.02)",
          opacity: loading ? 0.4 : 1,
          transition: "opacity 0.2s",
          cursor: "pointer",
        }}
      />

      {/* Play/Pause control */}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <button
          onClick={togglePlay}
          disabled={loading}
          style={{
            background: "rgba(68,170,255,0.12)",
            border: "1px solid rgba(68,170,255,0.25)",
            borderRadius: 6,
            color: "#4af",
            fontSize: 14,
            cursor: loading ? "default" : "pointer",
            padding: "4px 14px",
            opacity: loading ? 0.4 : 1,
            lineHeight: 1.4,
          }}
        >
          {playing ? "⏸" : "▶"}
        </button>
        {loading && (
          <span style={{ fontSize: 10, color: "#444" }}>Loading audio...</span>
        )}
      </div>
    </div>
  );
}
