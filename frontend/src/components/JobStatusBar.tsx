import { JobStatus } from "../types/transcription";

const STATUS_LABELS: Record<JobStatus, string> = {
  pending: "Preparing...",
  downloading: "Downloading audio...",
  converting: "Converting to WAV...",
  analyzing: "Detecting chords...",
  done: "Complete",
  failed: "Failed",
};

const ACTIVE_STATUSES: JobStatus[] = ["pending", "downloading", "converting", "analyzing"];

interface JobStatusBarProps {
  status: JobStatus;
  error?: string;
  progress: number;
  onCancel?: () => void;
}

export function JobStatusBar({ status, error, progress, onCancel }: JobStatusBarProps) {
  const isActive = ACTIVE_STATUSES.includes(status);
  const isDone = status === "done";
  const isFailed = status === "failed";

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "8px 12px",
        background: "rgba(255,255,255,0.03)",
        borderRadius: 8,
        border: "1px solid rgba(255,255,255,0.06)",
        minHeight: 36,
      }}
    >
      {isActive && (
        <div
          style={{
            width: 12,
            height: 12,
            borderRadius: "50%",
            border: "2px solid rgba(68,170,255,0.3)",
            borderTopColor: "#4af",
            animation: "spin 0.8s linear infinite",
            flexShrink: 0,
          }}
        />
      )}
      {isDone && (
        <div style={{ color: "#4f8", fontSize: 14, flexShrink: 0 }}>✓</div>
      )}
      {isFailed && (
        <div style={{ color: "#f55", fontSize: 14, flexShrink: 0 }}>✕</div>
      )}

      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: 11,
            color: isDone ? "#4f8" : isFailed ? "#f55" : "#aaa",
          }}
        >
          {STATUS_LABELS[status]}
          {isActive && progress > 0 && ` (${progress}%)`}
        </div>
        {isFailed && error && (
          <div
            style={{
              fontSize: 10,
              color: "#f66",
              marginTop: 2,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {error}
          </div>
        )}
      </div>

      {isActive && onCancel && (
        <button
          onClick={onCancel}
          style={{
            background: "none",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 4,
            color: "#555",
            fontSize: 10,
            cursor: "pointer",
            padding: "2px 8px",
          }}
        >
          Cancel
        </button>
      )}

      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}
