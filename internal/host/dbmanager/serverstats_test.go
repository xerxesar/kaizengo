package dbmanager

import (
	"os"
	"testing"
)

func TestParseLoadavg(t *testing.T) {
	load, err := parseLoadavg("1.50 0.75 0.25 2/100 42\n")
	if err != nil {
		t.Fatal(err)
	}
	if load.Load1 != 1.5 || load.Load5 != 0.75 || load.Load15 != 0.25 {
		t.Fatalf("load=%+v", load)
	}
	if _, err := parseLoadavg("nope"); err == nil {
		t.Fatal("expected error")
	}
}

func TestParseMeminfo(t *testing.T) {
	total, avail, err := parseMeminfo("MemTotal:       2048 kB\nMemFree: 10 kB\nMemAvailable:   1024 kB\n")
	if err != nil {
		t.Fatal(err)
	}
	if total != 2048*1024 || avail != 1024*1024 {
		t.Fatalf("total=%d avail=%d", total, avail)
	}
	if _, _, err := parseMeminfo("MemFree: 10 kB\n"); err == nil {
		t.Fatal("expected error")
	}
}

func TestCollectHostStats(t *testing.T) {
	stats := collectHostStats()
	if stats.NumCPU < 1 || stats.Goroutines < 1 || stats.GoVersion == "" || stats.Hostname == "" {
		t.Fatalf("%+v", stats)
	}
	if stats.Platforms == nil {
		t.Fatal("platforms should be an empty slice")
	}
	if _, err := os.Stat("/proc/loadavg"); err == nil && stats.Load == nil {
		t.Fatal("expected load average")
	}
	if _, err := os.Stat("/proc/meminfo"); err == nil && stats.Memory.Total == 0 {
		t.Fatal("expected host memory total")
	}
}
