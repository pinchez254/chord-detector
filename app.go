package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"gitlab.com/gomidi/midi/v2"
	_ "gitlab.com/gomidi/midi/v2/drivers/rtmididrv"
)

type App struct {
	ctx              context.Context
	mu               sync.Mutex
	activeNotes      map[uint8]bool
	sustainedNotes   map[uint8]bool
	pedalDown        bool
	midiStatus       string
	listenerCancel   context.CancelFunc
	currentPortIndex int
	transcription    *TranscriptionManager
	library          *LibraryManager
}

type AppConfig struct {
	PreferredPortName string `json:"preferred_port_name"`
}

func configFilePath() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	dir := filepath.Join(base, "chord-detector")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return "", err
	}
	return filepath.Join(dir, "config.json"), nil
}

func loadConfig() AppConfig {
	path, err := configFilePath()
	if err != nil {
		return AppConfig{}
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return AppConfig{}
	}
	var cfg AppConfig
	if err := json.Unmarshal(data, &cfg); err != nil {
		return AppConfig{}
	}
	return cfg
}

func saveConfig(cfg AppConfig) {
	path, err := configFilePath()
	if err != nil {
		return
	}
	data, _ := json.MarshalIndent(cfg, "", "  ")
	_ = os.WriteFile(path, data, 0644)
}

func NewApp() *App {
	lib, _ := NewLibraryManager()
	return &App{
		activeNotes:      make(map[uint8]bool),
		sustainedNotes:   make(map[uint8]bool),
		midiStatus:       "Searching...",
		currentPortIndex: -1,
		transcription:    NewTranscriptionManager(),
		library:          lib,
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	go func() {
		<-ctx.Done()
		midi.CloseDriver()
	}()
	go a.autoConnect()
	libDir := ""
	if a.library != nil {
		libDir = a.library.Dir()
	}
	_ = a.transcription.Start(ctx, libDir)
}

// --- Transcription methods (delegated to TranscriptionManager) ---

func (a *App) StartTranscription(sourceType, source string) (string, error) {
	return a.transcription.StartTranscription(sourceType, source)
}

func (a *App) GetTranscriptionStatus(jobID string) (*TranscriptionJob, error) {
	return a.transcription.GetTranscriptionStatus(jobID)
}

func (a *App) CancelTranscription(jobID string) error {
	return a.transcription.CancelTranscription(jobID)
}

func (a *App) PickAudioFile() (string, error) {
	path, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "Select Audio File",
		Filters: []runtime.FileFilter{
			{DisplayName: "Audio Files", Pattern: "*.mp3;*.wav;*.flac;*.m4a;*.ogg;*.aac"},
		},
	})
	return path, err
}

func (a *App) GetAudioServerPort() int {
	return a.transcription.GetAudioServerPort()
}

func (a *App) IsPythonServiceReady() bool {
	return a.transcription.IsPythonServiceReady()
}

// --- Library methods ---

func (a *App) SaveTranscription(jobID string) (*SavedSong, error) {
	if a.library == nil {
		return nil, fmt.Errorf("library not available")
	}
	job, ok := a.transcription.GetJob(jobID)
	if !ok {
		return nil, fmt.Errorf("job not found")
	}
	if job.Status != JobDone {
		return nil, fmt.Errorf("job is not complete")
	}
	wavPath := a.transcription.WavPath(jobID)
	song, err := a.library.SaveSong(job.Title, job.Source, job.SourceType, job.Chords, job.Duration, wavPath)
	if err != nil {
		return nil, err
	}
	a.library.SetLastSongID(song.ID)
	return song, nil
}

func (a *App) GetLibrary() ([]*SavedSong, error) {
	if a.library == nil {
		return nil, nil
	}
	return a.library.GetLibrary()
}

func (a *App) GetSong(id string) (*SavedSong, error) {
	if a.library == nil {
		return nil, fmt.Errorf("library not available")
	}
	return a.library.GetSong(id)
}

func (a *App) DeleteSong(id string) error {
	if a.library == nil {
		return nil
	}
	lastID := a.library.GetLastSongID()
	if err := a.library.DeleteSong(id); err != nil {
		return err
	}
	if lastID == id {
		a.library.SetLastSongID("")
	}
	return nil
}

func (a *App) GetLastSongID() string {
	if a.library == nil {
		return ""
	}
	return a.library.GetLastSongID()
}

func (a *App) SetLastSongID(id string) {
	if a.library != nil {
		a.library.SetLastSongID(id)
	}
}

func (a *App) domReady(ctx context.Context) {
	go a.broadcastStatus()
}

func (a *App) GetMidiPorts() []string {
	ins := midi.GetInPorts()
	names := make([]string, len(ins))
	for i, p := range ins {
		names[i] = p.String()
	}
	return names
}

func (a *App) SelectPort(index int) {
	go a.startListenerForPort(index)
}

func (a *App) GetCurrentPortIndex() int {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.currentPortIndex
}

func detectKeyCount(portName string) int {
	re := regexp.MustCompile(`(88|76|61|49|37|25)`)
	matches := re.FindStringSubmatch(portName)
	if len(matches) > 1 {
		val, _ := strconv.Atoi(matches[1])
		return val
	}
	return 61
}

func (a *App) autoConnect() {
	cfg := loadConfig()
	for attempt := 1; attempt <= 5; attempt++ {
		ins := midi.GetInPorts()
		if len(ins) > 0 {
			preferred := -1
			if cfg.PreferredPortName != "" {
				for i, p := range ins {
					if p.String() == cfg.PreferredPortName {
						preferred = i
						break
					}
				}
			}
			if preferred == -1 {
				for i, p := range ins {
					if !strings.Contains(strings.ToLower(p.String()), "iac") {
						preferred = i
						break
					}
				}
			}
			if preferred == -1 {
				preferred = 0
			}
			a.startListenerForPort(preferred)
			return
		}
		time.Sleep(time.Second)
	}
	a.setStatus("Disconnected")
}

func (a *App) startListenerForPort(index int) {
	a.mu.Lock()
	if a.listenerCancel != nil {
		a.listenerCancel()
	}
	listenerCtx, cancel := context.WithCancel(a.ctx)
	a.listenerCancel = cancel
	a.activeNotes = make(map[uint8]bool)
	a.sustainedNotes = make(map[uint8]bool)
	a.pedalDown = false
	a.mu.Unlock()

	runtime.EventsEmit(a.ctx, "midi_data", []int{})

	ins := midi.GetInPorts()
	if index < 0 || index >= len(ins) {
		a.mu.Lock()
		a.currentPortIndex = -1
		a.mu.Unlock()
		a.setStatus("Disconnected")
		return
	}

	in := ins[index]
	saveConfig(AppConfig{PreferredPortName: in.String()})
	a.mu.Lock()
	a.currentPortIndex = index
	a.mu.Unlock()
	a.setStatus("Connected: " + in.String())
	runtime.EventsEmit(a.ctx, "midi_keys", detectKeyCount(in.String()))

	stop, err := midi.ListenTo(in, func(msg midi.Message, timestampms int32) {
		var ch, key, vel uint8
		switch {
		case msg.GetNoteStart(&ch, &key, &vel):
			a.mu.Lock()
			if vel > 0 {
				a.activeNotes[key] = true
				delete(a.sustainedNotes, key) // Re-pressed, remove from sustain
			} else {
				a.handleNoteOff(key)
			}
			a.mu.Unlock()
			a.emitActiveNotes()

		case msg.GetNoteEnd(&ch, &key):
			a.mu.Lock()
			a.handleNoteOff(key)
			a.mu.Unlock()
			a.emitActiveNotes()

		case msg.GetControlChange(&ch, &key, &vel):
			if key == 64 { // Sustain Pedal
				a.mu.Lock()
				if vel >= 64 {
					a.pedalDown = true
				} else {
					a.pedalDown = false
					// Release all notes that were being held by the pedal
					for k := range a.sustainedNotes {
						delete(a.activeNotes, k)
					}
					a.sustainedNotes = make(map[uint8]bool)
				}
				a.mu.Unlock()
				a.emitActiveNotes()
			}
		}
	})

	if err != nil {
		a.setStatus("Error: " + err.Error())
		return
	}

	<-listenerCtx.Done()
	stop()
}

func (a *App) handleNoteOff(key uint8) {
	if a.pedalDown {
		a.sustainedNotes[key] = true
	} else {
		delete(a.activeNotes, key)
	}
}

func (a *App) broadcastStatus() {
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			a.mu.Lock()
			status := a.midiStatus
			a.mu.Unlock()
			runtime.EventsEmit(a.ctx, "midi_status", status)
		case <-a.ctx.Done():
			return
		}
	}
}

func (a *App) setStatus(status string) {
	a.mu.Lock()
	a.midiStatus = status
	a.mu.Unlock()
	runtime.EventsEmit(a.ctx, "midi_status", status)
}

func (a *App) emitActiveNotes() {
	a.mu.Lock()
	defer a.mu.Unlock()

	var notes []int
	for k := range a.activeNotes {
		notes = append(notes, int(k))
	}
	runtime.EventsEmit(a.ctx, "midi_data", notes)
}
