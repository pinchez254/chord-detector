package main

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"sort"
	"time"

	"github.com/google/uuid"
)

type SavedSong struct {
	ID         string       `json:"id"`
	Title      string       `json:"title"`
	Source     string       `json:"source"`
	SourceType string       `json:"sourceType"`
	Chords     []ChordEvent `json:"chords"`
	Duration   float64      `json:"duration"`
	SavedAt    time.Time    `json:"savedAt"`
}

type LibraryManager struct {
	dir string
}

func NewLibraryManager() (*LibraryManager, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	dir := filepath.Join(base, "chord-detector", "library")
	if err := os.MkdirAll(dir, 0755); err != nil {
		return nil, err
	}
	return &LibraryManager{dir: dir}, nil
}

func (lm *LibraryManager) Dir() string { return lm.dir }

func (lm *LibraryManager) SaveSong(title, source, sourceType string, chords []ChordEvent, duration float64, wavSrcPath string) (*SavedSong, error) {
	id := uuid.New().String()

	if err := copyFile(wavSrcPath, filepath.Join(lm.dir, id+".wav")); err != nil {
		return nil, err
	}

	song := &SavedSong{
		ID:         id,
		Title:      title,
		Source:     source,
		SourceType: sourceType,
		Chords:     chords,
		Duration:   duration,
		SavedAt:    time.Now(),
	}
	data, err := json.MarshalIndent(song, "", "  ")
	if err != nil {
		return nil, err
	}
	return song, os.WriteFile(filepath.Join(lm.dir, id+".json"), data, 0644)
}

func (lm *LibraryManager) GetLibrary() ([]*SavedSong, error) {
	entries, err := os.ReadDir(lm.dir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, err
	}
	var songs []*SavedSong
	for _, e := range entries {
		if e.IsDir() || filepath.Ext(e.Name()) != ".json" {
			continue
		}
		data, err := os.ReadFile(filepath.Join(lm.dir, e.Name()))
		if err != nil {
			continue
		}
		var s SavedSong
		if err := json.Unmarshal(data, &s); err != nil {
			continue
		}
		songs = append(songs, &s)
	}
	sort.Slice(songs, func(i, j int) bool {
		return songs[i].SavedAt.After(songs[j].SavedAt)
	})
	return songs, nil
}

func (lm *LibraryManager) GetSong(id string) (*SavedSong, error) {
	data, err := os.ReadFile(filepath.Join(lm.dir, id+".json"))
	if err != nil {
		return nil, err
	}
	var s SavedSong
	return &s, json.Unmarshal(data, &s)
}

func (lm *LibraryManager) DeleteSong(id string) error {
	_ = os.Remove(filepath.Join(lm.dir, id+".json"))
	_ = os.Remove(filepath.Join(lm.dir, id+".wav"))
	return nil
}

func (lm *LibraryManager) GetLastSongID() string {
	base, _ := os.UserConfigDir()
	data, err := os.ReadFile(filepath.Join(base, "chord-detector", "last_song_id"))
	if err != nil {
		return ""
	}
	return string(data)
}

func (lm *LibraryManager) SetLastSongID(id string) {
	base, _ := os.UserConfigDir()
	_ = os.WriteFile(filepath.Join(base, "chord-detector", "last_song_id"), []byte(id), 0644)
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	defer out.Close()
	_, err = io.Copy(out, in)
	return err
}
