import { useEffect, useRef } from "react";
import { ChordEvent } from "../types/transcription";

const TIMELINE_WIDTH = 840;
const MIN_PILL_WIDTH = 56;

interface ChordTimelineProps {
  chords: ChordEvent[];
  currentTime: number;
  totalDuration: number;
  onSeek: (time: number) => void;
}

export function ChordTimeline({
  chords,
  currentTime,
  totalDuration,
  onSeek,
}: ChordTimelineProps) {
  const pillRefs = useRef<(HTMLDivElement | null)[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeIndex =
    chords.length > 0
      ? [...chords].reverse().findIndex((c) => currentTime >= c.timestamp)
      : -1;
  const resolvedIndex =
    activeIndex === -1 ? -1 : chords.length - 1 - activeIndex;

  useEffect(() => {
    if (resolvedIndex >= 0 && pillRefs.current[resolvedIndex]) {
      pillRefs.current[resolvedIndex]!.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center",
      });
    }
  }, [resolvedIndex]);

  if (chords.length === 0) {
    return (
      <div
        style={{
          padding: "12px 0",
          fontSize: 11,
          color: "#333",
          textAlign: "center",
        }}
      >
        chord timeline will appear here
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      style={
        {
          display: "flex",
          overflowX: "auto",
          gap: 4,
          padding: "6px 0 8px",
          alignItems: "stretch",
          scrollbarWidth: "none",
          "--wails-draggable": "no-drag",
        } as React.CSSProperties
      }
    >
      {chords.map((chord, i) => {
        const width = Math.max(
          MIN_PILL_WIDTH,
          (chord.duration / Math.max(totalDuration, 1)) * TIMELINE_WIDTH,
        );
        const isActive = i === resolvedIndex;
        const isPast = i < resolvedIndex;

        return (
          <div
            key={i}
            ref={(el) => (pillRefs.current[i] = el)}
            onClick={() => onSeek(chord.timestamp)}
            style={{
              minWidth: width,
              width: width,
              flexShrink: 0,
              borderRadius: 6,
              padding: "4px 6px",
              cursor: "pointer",
              background: isActive
                ? "rgba(68,170,255,0.22)"
                : isPast
                  ? "rgba(255,255,255,0.03)"
                  : "rgba(255,255,255,0.05)",
              border: `1px solid ${isActive ? "rgba(68,170,255,0.5)" : "rgba(255,255,255,0.07)"}`,
              transition: "background 0.1s, border-color 0.1s",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: 2,
            }}
          >
            <div
              style={{
                fontSize: Math.min(14, Math.max(9, width / 6)),
                fontWeight: isActive ? 700 : 400,
                color: isActive ? "#4af" : isPast ? "#333" : "#888",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                maxWidth: "100%",
                transition: "color 0.1s",
              }}
            >
              {chord.chord}
            </div>
            <div style={{ fontSize: 8, color: "#2a2a2a" }}>
              {chord.timestamp.toFixed(1)}s
            </div>
          </div>
        );
      })}
    </div>
  );
}
