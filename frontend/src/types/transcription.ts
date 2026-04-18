export type JobStatus =
  | "pending"
  | "downloading"
  | "converting"
  | "analyzing"
  | "done"
  | "failed";

export interface ChordEvent {
  timestamp: number;
  duration: number;
  chord: string;
}

export interface TranscriptionJob {
  id: string;
  status: JobStatus;
  progress: number;
  error?: string;
  chords?: ChordEvent[];
  createdAt: string;
  title?: string;
  source?: string;
  sourceType?: string;
  duration?: number;
}

export interface SavedSong {
  id: string;
  title: string;
  source: string;
  sourceType: string;
  chords: ChordEvent[];
  duration: number;
  savedAt: string;
}
