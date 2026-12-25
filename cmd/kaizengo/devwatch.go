package main

import (
	"context"
	"io/fs"
	"path/filepath"
	"strings"
	"time"
)

type specFileStamp struct {
	modTime int64
	size    int64
}

func snapshotAppYAML(root string) map[string]specFileStamp {
	out := map[string]specFileStamp{}
	appsDir := filepath.Join(root, "apps")
	_ = filepath.WalkDir(appsDir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if path != appsDir {
				name := d.Name()
				if name == "node_modules" || strings.HasPrefix(name, ".") {
					return fs.SkipDir
				}
			}
			return nil
		}
		ext := strings.ToLower(filepath.Ext(path))
		if ext != ".yaml" && ext != ".yml" {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		out[path] = specFileStamp{modTime: info.ModTime().UnixNano(), size: info.Size()}
		return nil
	})
	return out
}

func specSnapshotsEqual(a, b map[string]specFileStamp) bool {
	if len(a) != len(b) {
		return false
	}
	for path, stamp := range a {
		if b[path] != stamp {
			return false
		}
	}
	return true
}

// watchAppYAML polls app YAML files and calls onChange after a debounce.
func watchAppYAML(
	ctx context.Context,
	root string,
	interval time.Duration,
	debounce time.Duration,
	onChange func(),
) {
	prev := snapshotAppYAML(root)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	var timer *time.Timer
	var timerC <-chan time.Time
	for {
		select {
		case <-ctx.Done():
			if timer != nil {
				timer.Stop()
			}
			return
		case <-ticker.C:
			cur := snapshotAppYAML(root)
			if specSnapshotsEqual(prev, cur) {
				continue
			}
			prev = cur
			if timer == nil {
				timer = time.NewTimer(debounce)
			} else {
				if !timer.Stop() {
					select {
					case <-timer.C:
					default:
					}
				}
				timer.Reset(debounce)
			}
			timerC = timer.C
		case <-timerC:
			timer = nil
			timerC = nil
			onChange()
		}
	}
}
