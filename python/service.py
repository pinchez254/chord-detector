"""
Chord detection FastAPI service.
Uses librosa chromagram + template matching to detect chords with timestamps.
"""

import os
import argparse
from typing import List

import numpy as np
import librosa
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import uvicorn

app = FastAPI(title="Chord Detector Service")

# 24 major/minor chord templates (12-dim chroma vectors)
_MAJOR = [1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0]
_MINOR = [1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0]

CHORD_TEMPLATES: dict[str, list[int]] = {}
NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

for i, note in enumerate(NOTE_NAMES):
    # Rotate template by semitone offset
    CHORD_TEMPLATES[f"{note}"] = _MAJOR[12 - i:] + _MAJOR[: 12 - i]
    CHORD_TEMPLATES[f"{note}m"] = _MINOR[12 - i:] + _MINOR[: 12 - i]

CHORD_TEMPLATE_ARRAYS = {k: np.array(v, dtype=float) for k, v in CHORD_TEMPLATES.items()}


class AnalyzeRequest(BaseModel):
    wav_path: str


class ChordEvent(BaseModel):
    timestamp: float
    duration: float
    chord: str


def match_chord(chroma_frame: np.ndarray) -> str:
    norm = np.linalg.norm(chroma_frame)
    if norm < 1e-4:
        return "N"
    frame = chroma_frame / norm
    best, best_score = "N", -1.0
    for name, template in CHORD_TEMPLATE_ARRAYS.items():
        score = float(np.dot(frame, template / np.linalg.norm(template)))
        if score > best_score:
            best_score, best = score, name
    return best


def merge_chords(raw: list[tuple[float, str]], hop_time: float) -> List[ChordEvent]:
    """Merge consecutive identical chords and drop segments < 0.5s."""
    if not raw:
        return []

    merged: list[tuple[float, float, str]] = []  # (start, end, chord)
    seg_start, seg_chord = raw[0]

    for i in range(1, len(raw)):
        t, chord = raw[i]
        if chord != seg_chord:
            merged.append((seg_start, t, seg_chord))
            seg_start, seg_chord = t, chord

    # Close last segment
    if raw:
        last_t = raw[-1][0] + hop_time
        merged.append((seg_start, last_t, seg_chord))

    # Drop very short segments (< 0.5s) by merging into previous
    result: List[ChordEvent] = []
    for start, end, chord in merged:
        duration = end - start
        if duration < 0.5 and result:
            # Extend the previous segment
            prev = result[-1]
            result[-1] = ChordEvent(
                timestamp=prev.timestamp,
                duration=prev.duration + duration,
                chord=prev.chord,
            )
        elif chord != "N":
            result.append(ChordEvent(timestamp=start, duration=duration, chord=chord))

    return result


@app.post("/analyze", response_model=List[ChordEvent])
def analyze(req: AnalyzeRequest):
    if not os.path.exists(req.wav_path):
        raise HTTPException(status_code=404, detail=f"File not found: {req.wav_path}")

    try:
        y, sr = librosa.load(req.wav_path, sr=22050, mono=True)
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Failed to load audio: {e}")

    hop_length = 4096  # ~0.186s per frame at 22050 Hz
    hop_time = hop_length / sr

    try:
        chroma = librosa.feature.chroma_cqt(y=y, sr=sr, hop_length=hop_length)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Chroma extraction failed: {e}")

    raw = [(i * hop_time, match_chord(chroma[:, i])) for i in range(chroma.shape[1])]
    return merge_chords(raw, hop_time)


@app.get("/health")
def health():
    return {"status": "ok"}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--host", type=str, default="127.0.0.1")
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")
