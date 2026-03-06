package main

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
	"gitlab.com/gomidi/midi/v2"
	_ "gitlab.com/gomidi/midi/v2/drivers/rtmididrv" // Essential driver for cross-platform MIDI
)

type App struct {
	ctx            context.Context
	mu             sync.Mutex
	activeNotes    map[uint8]bool
	midiStatus     string
	listenerCancel context.CancelFunc // cancels the current MIDI listener goroutine
}

func NewApp() *App {
	return &App{
		activeNotes: make(map[uint8]bool),
		midiStatus:  "Searching...",
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	// Close driver cleanly on shutdown
	go func() {
		<-ctx.Done()
		midi.CloseDriver()
	}()
	go a.autoConnect()
}

func (a *App) domReady(ctx context.Context) {
	go a.broadcastStatus()
}

// GetMidiPorts returns the names of all available MIDI input ports.
// Wails exposes this as a callable method from the frontend.
func (a *App) GetMidiPorts() []string {
	ins := midi.GetInPorts()
	names := make([]string, len(ins))
	for i, p := range ins {
		names[i] = p.String()
	}
	return names
}

// SelectPort switches the MIDI listener to the port at the given index.
// Wails exposes this as a callable method from the frontend.
func (a *App) SelectPort(index int) {
	go a.startListenerForPort(index)
}

// autoConnect picks the best port on startup (prefers hardware over IAC virtual buses).
func (a *App) autoConnect() {
	for attempt := 1; attempt <= 5; attempt++ {
		ins := midi.GetInPorts()
		if len(ins) > 0 {
			// Prefer hardware keyboards — skip IAC Driver virtual buses
			preferred := 0
			for i, p := range ins {
				if !strings.Contains(strings.ToLower(p.String()), "iac") {
					preferred = i
					break
				}
			}
			a.startListenerForPort(preferred)
			return
		}
		fmt.Printf("MIDI: no ports found (attempt %d/5), retrying...\n", attempt)
		time.Sleep(time.Second)
	}
	a.setStatus("Disconnected")
}

// startListenerForPort cancels any existing listener and starts a new one.
func (a *App) startListenerForPort(index int) {
	// Cancel the previous listener if running
	a.mu.Lock()
	if a.listenerCancel != nil {
		a.listenerCancel()
	}
	listenerCtx, cancel := context.WithCancel(a.ctx)
	a.listenerCancel = cancel
	// Clear notes when switching ports
	a.activeNotes = make(map[uint8]bool)
	a.mu.Unlock()

	runtime.EventsEmit(a.ctx, "midi_data", []int{})

	ins := midi.GetInPorts()
	if index < 0 || index >= len(ins) {
		a.setStatus("Disconnected")
		return
	}

	in := ins[index]
	fmt.Printf("MIDI connecting to: %s\n", in.String())
	a.setStatus("Connected: " + in.String())

	stop, err := midi.ListenTo(in, func(msg midi.Message, timestampms int32) {
		var ch, key, vel uint8
		switch {
		case msg.GetNoteStart(&ch, &key, &vel):
			a.mu.Lock()
			if vel > 0 {
				a.activeNotes[key] = true
			} else {
				delete(a.activeNotes, key)
			}
			a.mu.Unlock()
			a.emitActiveNotes()
		case msg.GetNoteEnd(&ch, &key):
			a.mu.Lock()
			delete(a.activeNotes, key)
			a.mu.Unlock()
			a.emitActiveNotes()
		}
	})

	if err != nil {
		fmt.Printf("Listen Error: %v\n", err)
		a.setStatus("Error: " + err.Error())
		return
	}

	// Block until this listener is cancelled (port switch or app shutdown)
	<-listenerCtx.Done()
	stop()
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
