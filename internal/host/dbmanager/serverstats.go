package dbmanager

import (
	"bufio"
	"fmt"
	"os"
	"runtime"
	"strconv"
	"strings"
	"time"
)

var processStarted = time.Now()

// ServerStats is the host snapshot shown in the database manager.
type ServerStats struct {
	Hostname      string          `json:"hostname"`
	GoVersion     string          `json:"go_version"`
	NumCPU        int             `json:"num_cpu"`
	Goroutines    int             `json:"goroutines"`
	UptimeSec     int64           `json:"uptime_sec"`
	Load          *LoadStats      `json:"load,omitempty"`
	Memory        MemoryStats     `json:"memory"`
	Platforms     []string        `json:"platforms"`
	Postgres      *PostgresStatus `json:"postgres,omitempty"`
	PostgresError string          `json:"postgres_error,omitempty"`
}

// LoadStats is the 1, 5, and 15 minute load average.
type LoadStats struct {
	Load1  float64 `json:"load1"`
	Load5  float64 `json:"load5"`
	Load15 float64 `json:"load15"`
}

// MemoryStats mixes Go runtime allocation with host memory when /proc/meminfo is available.
type MemoryStats struct {
	Alloc     uint64 `json:"alloc"`
	Sys       uint64 `json:"sys"`
	HeapAlloc uint64 `json:"heap_alloc"`
	HeapInuse uint64 `json:"heap_inuse"`
	Total     uint64 `json:"total,omitempty"`
	Available uint64 `json:"available,omitempty"`
	Used      uint64 `json:"used,omitempty"`
}

func collectHostStats() ServerStats {
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	host, _ := os.Hostname()
	stats := ServerStats{
		Hostname:   host,
		GoVersion:  runtime.Version(),
		NumCPU:     runtime.NumCPU(),
		Goroutines: runtime.NumGoroutine(),
		UptimeSec:  int64(time.Since(processStarted).Seconds()),
		Platforms:  []string{},
		Memory: MemoryStats{
			Alloc:     ms.Alloc,
			Sys:       ms.Sys,
			HeapAlloc: ms.HeapAlloc,
			HeapInuse: ms.HeapInuse,
		},
	}
	if raw, err := os.ReadFile("/proc/loadavg"); err == nil {
		if load, err := parseLoadavg(string(raw)); err == nil {
			stats.Load = load
		}
	}
	if raw, err := os.ReadFile("/proc/meminfo"); err == nil {
		if total, avail, err := parseMeminfo(string(raw)); err == nil {
			stats.Memory.Total = total
			stats.Memory.Available = avail
			if total >= avail {
				stats.Memory.Used = total - avail
			}
		}
	}
	return stats
}

func parseLoadavg(s string) (*LoadStats, error) {
	fields := strings.Fields(s)
	if len(fields) < 3 {
		return nil, fmt.Errorf("loadavg: short")
	}
	vals := make([]float64, 3)
	for i := 0; i < 3; i++ {
		n, err := strconv.ParseFloat(fields[i], 64)
		if err != nil {
			return nil, fmt.Errorf("loadavg: %w", err)
		}
		vals[i] = n
	}
	return &LoadStats{Load1: vals[0], Load5: vals[1], Load15: vals[2]}, nil
}

func parseMeminfo(s string) (total, available uint64, err error) {
	var gotTotal, gotAvail bool
	sc := bufio.NewScanner(strings.NewReader(s))
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 2 {
			continue
		}
		n, convErr := strconv.ParseUint(fields[1], 10, 64)
		if convErr != nil {
			continue
		}
		switch fields[0] {
		case "MemTotal:":
			total = n * 1024
			gotTotal = true
		case "MemAvailable:":
			available = n * 1024
			gotAvail = true
		}
	}
	if !gotTotal || !gotAvail {
		return 0, 0, fmt.Errorf("meminfo: missing MemTotal or MemAvailable")
	}
	return total, available, nil
}
