package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type JobStatus string

const (
	JobPending     JobStatus = "pending"
	JobDownloading JobStatus = "downloading"
	JobConverting  JobStatus = "converting"
	JobAnalyzing   JobStatus = "analyzing"
	JobDone        JobStatus = "done"
	JobFailed      JobStatus = "failed"
)

type ChordEvent struct {
	Timestamp float64 `json:"timestamp"`
	Duration  float64 `json:"duration"`
	Chord     string  `json:"chord"`
}

type TranscriptionJob struct {
	ID        string       `json:"id"`
	Status    JobStatus    `json:"status"`
	Progress  int          `json:"progress"`
	Error     string       `json:"error,omitempty"`
	Chords    []ChordEvent `json:"chords,omitempty"`
	CreatedAt time.Time    `json:"createdAt"`
	cancel    context.CancelFunc
}

type TranscriptionManager struct {
	ctx             context.Context
	mu              sync.RWMutex
	jobs            map[string]*TranscriptionJob
	pythonProc      *os.Process
	tempDir         string
	audioServerPort int
	serviceReady    bool
}

func NewTranscriptionManager() *TranscriptionManager {
	return &TranscriptionManager{
		jobs: make(map[string]*TranscriptionJob),
	}
}

func (tm *TranscriptionManager) Start(ctx context.Context) error {
	tm.ctx = ctx

	dir := filepath.Join(os.TempDir(), "chord-detector-transcription")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return fmt.Errorf("failed to create temp dir: %w", err)
	}
	tm.tempDir = dir

	if err := tm.startAudioServer(); err != nil {
		return fmt.Errorf("failed to start audio server: %w", err)
	}

	go tm.startPythonService()

	go func() {
		<-ctx.Done()
		tm.mu.Lock()
		proc := tm.pythonProc
		tm.mu.Unlock()
		if proc != nil {
			_ = proc.Signal(os.Interrupt)
		}
	}()

	return nil
}

func (tm *TranscriptionManager) startAudioServer() error {
	mux := http.NewServeMux()
	mux.Handle("/audio/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		http.StripPrefix("/audio/", http.FileServer(http.Dir(tm.tempDir))).ServeHTTP(w, r)
	}))

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	tm.audioServerPort = ln.Addr().(*net.TCPAddr).Port
	go func() { _ = http.Serve(ln, mux) }()
	return nil
}

func (tm *TranscriptionManager) startPythonService() {
	// Prefer the project venv Python (has all deps installed)
	python3, err := findBinaryOrdered(
		"python/.venv/bin/python3",
		"/opt/homebrew/bin/python3",
		"/usr/local/bin/python3",
		"/usr/bin/python3",
	)
	if err != nil {
		runtime.EventsEmit(tm.ctx, "python_service_error", "python3 not found. Install Python 3.")
		return
	}

	scriptPath := tm.findPythonScript()
	if scriptPath == "" {
		runtime.EventsEmit(tm.ctx, "python_service_error", "Python service script not found.")
		return
	}

	cmd := exec.CommandContext(tm.ctx, python3, scriptPath)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr

	if err := cmd.Start(); err != nil {
		runtime.EventsEmit(tm.ctx, "python_service_error", "Failed to start Python service: "+err.Error())
		return
	}

	tm.mu.Lock()
	tm.pythonProc = cmd.Process
	tm.mu.Unlock()

	// Poll /health until ready (up to 30s)
	deadline := time.Now().Add(30 * time.Second)
	for time.Now().Before(deadline) {
		resp, err := http.Get("http://127.0.0.1:8765/health")
		if err == nil {
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				tm.mu.Lock()
				tm.serviceReady = true
				tm.mu.Unlock()
				runtime.EventsEmit(tm.ctx, "python_service_ready", true)
				return
			}
		}
		time.Sleep(300 * time.Millisecond)
	}

	runtime.EventsEmit(tm.ctx, "python_service_error", "Python service did not start in time.")
}

func (tm *TranscriptionManager) findPythonScript() string {
	// dev: relative to working dir
	if _, err := os.Stat("python/service.py"); err == nil {
		abs, _ := filepath.Abs("python/service.py")
		return abs
	}
	// bundled: relative to executable
	if exe, err := os.Executable(); err == nil {
		candidate := filepath.Join(filepath.Dir(exe), "python", "service.py")
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
		// macOS .app bundle
		candidate = filepath.Join(filepath.Dir(exe), "..", "Resources", "python", "service.py")
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
	}
	return ""
}

func findBinary(name string, fallbacks ...string) (string, error) {
	if p, err := exec.LookPath(name); err == nil {
		return p, nil
	}
	for _, fb := range fallbacks {
		if _, err := os.Stat(fb); err == nil {
			return fb, nil
		}
	}
	return "", fmt.Errorf("%s not found", name)
}

// findBinaryOrdered checks each path in order and returns the first that exists.
func findBinaryOrdered(paths ...string) (string, error) {
	for _, p := range paths {
		if _, err := os.Stat(p); err == nil {
			return p, nil
		}
		if abs, err := exec.LookPath(p); err == nil {
			return abs, nil
		}
	}
	return "", fmt.Errorf("none of %v found", paths)
}

// StartTranscription creates a job and begins the pipeline.
// sourceType: "file" or "youtube". source: file path or YouTube URL.
func (tm *TranscriptionManager) StartTranscription(sourceType, source string) (string, error) {
	if source == "" {
		return "", fmt.Errorf("source cannot be empty")
	}

	jobCtx, cancel := context.WithCancel(tm.ctx)
	job := &TranscriptionJob{
		ID:        uuid.New().String(),
		Status:    JobPending,
		Progress:  0,
		CreatedAt: time.Now(),
		cancel:    cancel,
	}

	tm.mu.Lock()
	tm.jobs[job.ID] = job
	tm.mu.Unlock()

	go tm.processJob(jobCtx, job, sourceType, source)
	return job.ID, nil
}

// GetTranscriptionStatus returns a copy of the job (safe to marshal to JSON).
func (tm *TranscriptionManager) GetTranscriptionStatus(jobID string) (*TranscriptionJob, error) {
	tm.mu.RLock()
	job, ok := tm.jobs[jobID]
	tm.mu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("job %s not found", jobID)
	}
	// Return a shallow copy without the cancel func (not JSON-serializable).
	tm.mu.RLock()
	copy := &TranscriptionJob{
		ID:        job.ID,
		Status:    job.Status,
		Progress:  job.Progress,
		Error:     job.Error,
		Chords:    job.Chords,
		CreatedAt: job.CreatedAt,
	}
	tm.mu.RUnlock()
	return copy, nil
}

// CancelTranscription cancels a running job.
func (tm *TranscriptionManager) CancelTranscription(jobID string) error {
	tm.mu.RLock()
	job, ok := tm.jobs[jobID]
	tm.mu.RUnlock()
	if !ok {
		return fmt.Errorf("job %s not found", jobID)
	}
	if job.cancel != nil {
		job.cancel()
	}
	return nil
}

// GetAudioServerPort returns the port of the local audio file HTTP server.
func (tm *TranscriptionManager) GetAudioServerPort() int {
	return tm.audioServerPort
}

// IsPythonServiceReady reports whether the Python sidecar is up.
func (tm *TranscriptionManager) IsPythonServiceReady() bool {
	tm.mu.RLock()
	defer tm.mu.RUnlock()
	return tm.serviceReady
}

func (tm *TranscriptionManager) updateJob(job *TranscriptionJob, status JobStatus, progress int) {
	tm.mu.Lock()
	job.Status = status
	job.Progress = progress
	tm.mu.Unlock()
	runtime.EventsEmit(tm.ctx, "transcription_update", job.ID)
}

func (tm *TranscriptionManager) failJob(job *TranscriptionJob, errMsg string) {
	tm.mu.Lock()
	job.Status = JobFailed
	job.Error = errMsg
	tm.mu.Unlock()
	runtime.EventsEmit(tm.ctx, "transcription_update", job.ID)
}

func (tm *TranscriptionManager) processJob(ctx context.Context, job *TranscriptionJob, sourceType, source string) {
	inputPath := source

	// Step 1: Download if YouTube
	if sourceType == "youtube" {
		tm.updateJob(job, JobDownloading, 10)

		ytdlp, err := findBinary("yt-dlp",
			"/opt/homebrew/bin/yt-dlp",
			"/usr/local/bin/yt-dlp",
		)
		if err != nil {
			tm.failJob(job, "yt-dlp not installed. Run: brew install yt-dlp")
			return
		}

		ffmpegPath, _ := findBinary("ffmpeg",
			"/opt/homebrew/bin/ffmpeg",
			"/usr/local/bin/ffmpeg",
		)

		outTemplate := filepath.Join(tm.tempDir, job.ID+".%(ext)s")
		args := []string{
			"--no-playlist", "-x", "--audio-format", "mp3",
			"--audio-quality", "0",
			"-o", outTemplate,
		}
		if ffmpegPath != "" {
			args = append(args, "--ffmpeg-location", ffmpegPath)
		}
		args = append(args, source)
		cmd := exec.CommandContext(ctx, ytdlp, args...)
		if out, err := cmd.CombinedOutput(); err != nil {
			tm.failJob(job, "Download failed: "+string(out))
			return
		}

		// Find the downloaded file
		downloaded, err := filepath.Glob(filepath.Join(tm.tempDir, job.ID+".*"))
		if err != nil || len(downloaded) == 0 {
			tm.failJob(job, "Downloaded file not found")
			return
		}
		inputPath = downloaded[0]
	}

	// Step 2: Convert to WAV via ffmpeg
	tm.updateJob(job, JobConverting, 30)

	ffmpeg, err := findBinary("ffmpeg",
		"/opt/homebrew/bin/ffmpeg",
		"/usr/local/bin/ffmpeg",
	)
	if err != nil {
		tm.failJob(job, "ffmpeg not installed. Run: brew install ffmpeg")
		return
	}

	wavPath := filepath.Join(tm.tempDir, job.ID+".wav")
	cmd := exec.CommandContext(ctx, ffmpeg,
		"-y", "-i", inputPath,
		"-ar", "22050", "-ac", "1", "-f", "wav",
		wavPath,
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		tm.failJob(job, "Conversion failed: "+string(out))
		return
	}

	// Step 3: Analyze with Python service
	tm.updateJob(job, JobAnalyzing, 60)

	chords, err := tm.callPythonService(ctx, wavPath)
	if err != nil {
		tm.failJob(job, "Analysis failed: "+err.Error())
		return
	}

	// Done
	tm.mu.Lock()
	job.Status = JobDone
	job.Progress = 100
	job.Chords = chords
	tm.mu.Unlock()
	runtime.EventsEmit(tm.ctx, "transcription_update", job.ID)
}

type analyzeRequest struct {
	WavPath string `json:"wav_path"`
}

func (tm *TranscriptionManager) callPythonService(ctx context.Context, wavPath string) ([]ChordEvent, error) {
	body, _ := json.Marshal(analyzeRequest{WavPath: wavPath})

	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		"http://127.0.0.1:8765/analyze",
		bytes.NewReader(body),
	)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")

	// Long timeout: analysis of a 5-min file can take ~30s
	client := &http.Client{Timeout: 5 * time.Minute}
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("python service unreachable: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(resp.Body)
		return nil, fmt.Errorf("python service error %d: %s", resp.StatusCode, string(msg))
	}

	var chords []ChordEvent
	if err := json.NewDecoder(resp.Body).Decode(&chords); err != nil {
		return nil, fmt.Errorf("invalid response from python service: %w", err)
	}
	return chords, nil
}
