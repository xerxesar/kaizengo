package main

import (
	"context"
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
	"golang.org/x/term"
)

const viteDevReloadPath = "/__kaizengo_dev/reload"

func runDev(args []string) error {
	fs := flag.NewFlagSet("dev", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	noDocs := fs.Bool("no-docs", false, "do not start developer docs (zensical)")
	if err := fs.Parse(args); err != nil {
		return err
	}

	root, err := findModuleRoot()
	if err != nil {
		return err
	}

	fmt.Println()
	fmt.Println("  Shell   → http://localhost:5173/app/core/home")
	fmt.Println("  API     → http://localhost:8080 (proxied via Vite)")
	fmt.Println()
	fmt.Println("  Keys: r generate + reload API · R reload shell · q quit")
	fmt.Println()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var mu sync.Mutex
	var serverCmd, viteCmd, docsCmd *exec.Cmd

	start := func(name string, slot **exec.Cmd, startFn func() (*exec.Cmd, error)) error {
		mu.Lock()
		defer mu.Unlock()
		stopLocked(slot)
		cmd, err := startFn()
		if err != nil {
			return err
		}
		*slot = cmd
		go func() {
			err := cmd.Wait()
			if ctx.Err() != nil {
				return
			}
			mu.Lock()
			defer mu.Unlock()
			if *slot == cmd {
				*slot = nil
				fmt.Fprintf(os.Stderr, "\n[%s] exited", name)
				if err != nil {
					fmt.Fprintf(os.Stderr, ": %v", err)
				}
				fmt.Fprintln(os.Stderr)
			}
		}()
		return nil
	}

	startServer := func() error {
		return start("server", &serverCmd, func() (*exec.Cmd, error) {
			cmd := exec.Command("go", "run", "./cmd/server")
			cmd.Dir = root
			cmd.Env = append(os.Environ(), "KaizenGo_DEV=1")
			cmd.Stdout = os.Stdout
			cmd.Stderr = os.Stderr
			cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
			if err := cmd.Start(); err != nil {
				return nil, err
			}
			return cmd, nil
		})
	}

	spaDir := filepath.Join(root, "apps", "core", "spa")
	startVite := func() error {
		return start("vite", &viteCmd, func() (*exec.Cmd, error) {
			cmd := exec.Command("npm", "run", "dev")
			cmd.Dir = spaDir
			cmd.Stdout = os.Stdout
			cmd.Stderr = os.Stderr
			cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
			if err := cmd.Start(); err != nil {
				return nil, err
			}
			return cmd, nil
		})
	}

	startDocs := func() error {
		if *noDocs {
			return nil
		}
		return start("docs", &docsCmd, func() (*exec.Cmd, error) {
			cmd := exec.Command("make", "docs")
			cmd.Dir = root
			cmd.Stdout = os.Stdout
			cmd.Stderr = os.Stderr
			cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
			if err := cmd.Start(); err != nil {
				return nil, err
			}
			return cmd, nil
		})
	}

	if err := startServer(); err != nil {
		return fmt.Errorf("server: %w", err)
	}
	if err := startVite(); err != nil {
		return fmt.Errorf("vite: %w", err)
	}
	if err := startDocs(); err != nil {
		return fmt.Errorf("docs: %w", err)
	}

	shutdown := func() {
		cancel()
		mu.Lock()
		defer mu.Unlock()
		stopLocked(&serverCmd)
		stopLocked(&viteCmd)
		stopLocked(&docsCmd)
	}

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-sig
		shutdown()
		os.Exit(0)
	}()

	reloadShell := func() {
		fmt.Fprintln(os.Stderr, "\n[dev] reloading shell (browser)…")
		client := &http.Client{Timeout: 3 * time.Second}
		resp, err := client.Post("http://127.0.0.1:5173"+viteDevReloadPath, "text/plain", nil)
		if err != nil {
			fmt.Fprintf(os.Stderr, "[dev] shell reload failed: %v\n", err)
			return
		}
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusNoContent {
			fmt.Fprintf(os.Stderr, "[dev] shell reload: unexpected status %s\n", resp.Status)
		}
	}

	waitPlatformHealth := func() bool {
		client := &http.Client{Timeout: 500 * time.Millisecond}
		for range 80 {
			resp, err := client.Get("http://127.0.0.1:8080/health")
			if err == nil {
				_ = resp.Body.Close()
				if resp.StatusCode == http.StatusOK {
					return true
				}
			}
			time.Sleep(200 * time.Millisecond)
		}
		return false
	}

	reloadPlatform := func() {
		fmt.Fprintln(os.Stderr, "\n[dev] generating types…")
		if err := generateAppTypes(nil, false); err != nil {
			fmt.Fprintf(os.Stderr, "[dev] generate failed: %v\n", err)
			fmt.Fprintln(os.Stderr, "[dev] API left running (fix the spec and press r)")
			return
		}
		fmt.Fprintln(os.Stderr, "[dev] reloading platform (API)…")
		if err := startServer(); err != nil {
			fmt.Fprintf(os.Stderr, "[dev] platform reload failed: %v\n", err)
			return
		}
		go func() {
			if waitPlatformHealth() {
				reloadShell()
			} else {
				fmt.Fprintln(os.Stderr, "[dev] API did not become healthy in time")
			}
		}()
	}

	waitChild := func(cmd *exec.Cmd) {
		if cmd != nil {
			_ = cmd.Wait()
		}
	}

	if !term.IsTerminal(int(os.Stdin.Fd())) {
		fmt.Fprintln(os.Stderr, "[dev] non-interactive; child logs only (no r/R/q)")
		mu.Lock()
		srv, vit := serverCmd, viteCmd
		mu.Unlock()
		done := make(chan struct{}, 2)
		go func() { waitChild(srv); done <- struct{}{} }()
		go func() { waitChild(vit); done <- struct{}{} }()
		<-done
		shutdown()
		return nil
	}

	fd := int(os.Stdin.Fd())
	oldTermios, err := enableKeyReader(fd)
	if err != nil {
		fmt.Fprintf(os.Stderr, "[dev] keyboard shortcuts disabled (%v); waiting on child processes…\n", err)
		<-ctx.Done()
		return nil
	}
	defer restoreTermios(fd, oldTermios)

	buf := make([]byte, 8)
	for ctx.Err() == nil {
		n, err := os.Stdin.Read(buf)
		if err != nil || n == 0 {
			time.Sleep(100 * time.Millisecond)
			continue
		}
		switch buf[0] {
		case 'q', 'Q':
			fmt.Fprintln(os.Stderr, "\n[dev] quitting…")
			shutdown()
			return nil
		case 'r':
			reloadPlatform()
		case 'R':
			reloadShell()
		}
	}
	return nil
}

func stopLocked(slot **exec.Cmd) {
	cmd := *slot
	if cmd == nil || cmd.Process == nil {
		return
	}
	pgid, err := syscall.Getpgid(cmd.Process.Pid)
	if err == nil {
		_ = syscall.Kill(-pgid, syscall.SIGTERM)
	} else {
		_ = cmd.Process.Signal(syscall.SIGTERM)
	}
	done := make(chan struct{})
	go func() {
		_ = cmd.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		if pgid, err := syscall.Getpgid(cmd.Process.Pid); err == nil {
			_ = syscall.Kill(-pgid, syscall.SIGKILL)
		} else {
			_ = cmd.Process.Kill()
		}
		<-done
	}
	*slot = nil
}

// enableKeyReader turns off canonical mode for single-key reads but keeps OPOST so
// child process logs still get CRLF on the tty (term.MakeRaw breaks line wrapping).
func enableKeyReader(fd int) (*unix.Termios, error) {
	termios, err := unix.IoctlGetTermios(fd, unix.TCGETS)
	if err != nil {
		return nil, err
	}
	saved := *termios
	termios.Lflag &^= unix.ICANON | unix.ECHO
	termios.Cc[unix.VMIN] = 1
	termios.Cc[unix.VTIME] = 0
	if err := unix.IoctlSetTermios(fd, unix.TCSETS, termios); err != nil {
		return nil, err
	}
	return &saved, nil
}

func restoreTermios(fd int, saved *unix.Termios) error {
	return unix.IoctlSetTermios(fd, unix.TCSETS, saved)
}