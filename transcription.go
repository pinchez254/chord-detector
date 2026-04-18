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
	"strings"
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
	ID         string       `json:"id"`
	Status     JobStatus    `json:"status"`
	Progress   int          `json:"progress"`
	Error      string       `json:"error,omitempty"`
	Chords     []ChordEvent `json:"chords,omitempty"`
	CreatedAt  time.Time    `json:"createdAt"`
	Title      string       `json:"title,omitempty"`
	Source     string       `json:"source,omitempty"`
	SourceType string       `json:"sourceType,omitempty"`
	Duration   float64      `json:"duration,omitempty"`
	cancel     context.CancelFunc
}

type TranscriptionManager struct {
	ctx             context.Context
	mu              sync.RWMutex
	jobs            map[string]*TranscriptionJob
	pythonProc      *os.Process
	tempDir         string
	libraryDir      string
	audioServerPort int
	serviceReady    bool
}

func NewTranscriptionManager() *TranscriptionManager {
	return &TranscriptionManager{
		jobs: make(map[string]*TranscriptionJob),
	}
}

func (tm *TranscriptionManager) Start(ctx context.Context, libraryDir string) error {
	tm.ctx = ctx
	tm.libraryDir = libraryDir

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
	corsServe := func(dir string) http.HandlerFunc {
		fs := http.FileServer(http.Dir(dir))
		return func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Access-Control-Allow-Origin", "*")
			if r.Method == http.MethodOptions {
				w.WriteHeader(http.StatusNoContent)
				return
			}
			fs.ServeHTTP(w, r)
		}
	}

	mux := http.NewServeMux()
	mux.Handle("/audio/", http.StripPrefix("/audio/", corsServe(tm.tempDir)))
	// Library audio served separately so URLs are stable across sessions
	mux.HandleFunc("/library/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		http.StripPrefix("/library/", http.FileServer(http.Dir(tm.libraryDir))).ServeHTTP(w, r)
	})

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return err
	}
	tm.audioServerPort = ln.Addr().(*net.TCPAddr).Port
	go func() { _ = http.Serve(ln, mux) }()
	return nil
}

func (tm *TranscriptionManager) startPythonService() {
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
	if _, err := os.Stat("python/service.py"); err == nil {
		abs, _ := filepath.Abs("python/service.py")
		return abs
	}
	if exe, err := os.Executable(); err == nil {
		for _, rel := range []string{
			filepath.Join(filepath.Dir(exe), "python", "service.py"),
			filepath.Join(filepath.Dir(exe), "..", "Resources", "python", "service.py"),
		} {
			if _, err := os.Stat(rel); err == nil {
				return rel
			}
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

func (tm *TranscriptionManager) StartTranscription(sourceType, source string) (string, error) {
	if source == "" {
		return "", fmt.Errorf("source cannot be empty")
	}

	title := titleFromSource(sourceType, source)

	jobCtx, cancel := context.WithCancel(tm.ctx)
	job := &TranscriptionJob{
		ID:         uuid.New().String(),
		Status:     JobPending,
		Progress:   0,
		CreatedAt:  time.Now(),
		Title:      title,
		Source:     source,
		SourceType: sourceType,
		cancel:     cancel,
	}

	tm.mu.Lock()
	tm.jobs[job.ID] = job
	tm.mu.Unlock()

	go tm.processJob(jobCtx, job, sourceType, source)
	return job.ID, nil
}

func titleFromSource(sourceType, source string) string {
	if sourceType == "file" {
		base := filepath.Base(source)
		return strings.TrimSuffix(base, filepath.Ext(base))
	}
	// YouTube: strip query params for display
	if idx := strings.Index(source, "?"); idx > 0 {
		return source[:idx]
	}
	return source
}

func (tm *TranscriptionManager) GetTranscriptionStatus(jobID string) (*TranscriptionJob, error) {
	tm.mu.RLock()
	job, ok := tm.jobs[jobID]
	tm.mu.RUnlock()
	if !ok {
		return nil, fmt.Errorf("job %s not found", jobID)
	}
	tm.mu.RLock()
	defer tm.mu.RUnlock()
	return &TranscriptionJob{
		ID:         job.ID,
		Status:     job.Status,
		Progress:   job.Progress,
		Error:      job.Error,
		Chords:     job.Chords,
		CreatedAt:  job.CreatedAt,
		Title:      job.Title,
		Source:     job.Source,
		SourceType: job.SourceType,
		Duration:   job.Duration,
	}, nil
}

// GetJob returns the raw job (internal use for saving).
func (tm *TranscriptionManager) GetJob(jobID string) (*TranscriptionJob, bool) {
	tm.mu.RLock()
	defer tm.mu.RUnlock()
	job, ok := tm.jobs[jobID]
	return job, ok
}

// WavPath returns the temp WAV path for a job.
func (tm *TranscriptionManager) WavPath(jobID string) string {
	return filepath.Join(tm.tempDir, jobID+".wav")
}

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

func (tm *TranscriptionManager) GetAudioServerPort() int {
	return tm.audioServerPort
}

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

	if sourceType == "youtube" {
		tm.updateJob(job, JobDownloading, 5)

		ytdlp, err := findBinary("yt-dlp",
			"/opt/homebrew/bin/yt-dlp",
			"/usr/local/bin/yt-dlp",
		)
		if err != nil {
			tm.failJob(job, "yt-dlp not installed. Run: brew install yt-dlp")
			return
		}

		// Fetch video title (best-effort)
		if titleOut, err := exec.CommandContext(ctx, ytdlp, "--get-title", "--no-playlist", source).Output(); err == nil {
			if t := strings.TrimSpace(string(titleOut)); t != "" {
				tm.mu.Lock()
				job.Title = t
				tm.mu.Unlock()
			}
		}

		tm.updateJob(job, JobDownloading, 10)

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

		downloaded, err := filepath.Glob(filepath.Join(tm.tempDir, job.ID+".*"))
		if err != nil || len(downloaded) == 0 {
			tm.failJob(job, "Downloaded file not found")
			return
		}
		inputPath = downloaded[0]
	}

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

	tm.updateJob(job, JobAnalyzing, 60)

	chords, err := tm.callPythonService(ctx, wavPath)
	if err != nil {
		tm.failJob(job, "Analysis failed: "+err.Error())
		return
	}

	var duration float64
	if len(chords) > 0 {
		last := chords[len(chords)-1]
		duration = last.Timestamp + last.Duration
	}

	tm.mu.Lock()
	job.Status = JobDone
	job.Progress = 100
	job.Chords = chords
	job.Duration = duration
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
