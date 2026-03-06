package main

import (
	"context"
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
	ctx            context.Context
	mu             sync.Mutex
	activeNotes    map[uint8]bool
	sustainedNotes map[uint8]bool
	pedalDown      bool
	midiStatus     string
	listenerCancel context.CancelFunc
}

func NewApp() *App {
	return &App{
		activeNotes:    make(map[uint8]bool),
		sustainedNotes: make(map[uint8]bool),
		midiStatus:     "Searching...",
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	go func() {
		<-ctx.Done()
		midi.CloseDriver()
	}()
	go a.autoConnect()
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
	for attempt := 1; attempt <= 5; attempt++ {
		ins := midi.GetInPorts()
		if len(ins) > 0 {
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
		a.setStatus("Disconnected")
		return
	}

	in := ins[index]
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
