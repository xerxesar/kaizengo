package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"kaizengo/internal/host/module"

	"golang.org/x/sys/unix"
	"golang.org/x/term"
)

type devPlatformStatus struct {
	OK       bool   `json:"ok"`
	Database string `json:"database"`
	Error    string `json:"error"`
	Warnings []struct {
		App           string `json:"app"`
		Error         string `json:"error"`
		RebaseStatus  string `json:"rebaseStatus"`
		ConflictCount int    `json:"conflictCount"`
	} `json:"warnings"`
}

type devProc struct {
	cmd  *exec.Cmd
	done chan struct{}
}

const viteDevReloadPath = "/__kaizengo_dev/reload"
const viteDevViewReloadPath = "/__kaizengo_dev/reload-view"

func runDev(args []string) error {
	fs := flag.NewFlagSet("dev", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	noDocs := fs.Bool("no-docs", false, "do not start developer docs (zensical)")
	autoReload := fs.Bool("auto-reload", false, "reload browser when the API restarts (see make dev DEV_AUTO_RELOAD=1)")
	specAutoReloadDefault := true
	if v := strings.TrimSpace(os.Getenv("KaizenGo_DEV_SPEC_AUTO_RELOAD")); v != "" {
		if b, err := strconv.ParseBool(v); err == nil {
			specAutoReloadDefault = b
		}
	}
	specAutoReload := fs.Bool("spec-auto-reload", specAutoReloadDefault, "watch app YAML and regenerate types + reload API + refresh view on save (see make dev SPEC_AUTO_RELOAD=0)")
	if err := fs.Parse(args); err != nil {
		return err
	}
	autoReloadOn := *autoReload || module.DevAutoReload()
	specAutoReloadOn := *specAutoReload

	root, err := findModuleRoot()
	if err != nil {
		return err
	}

	fmt.Println()
	fmt.Println("  Shell   → http://localhost:5173/app/home/home")
	fmt.Println("  API     → http://localhost:8080 (proxied via Vite)")
	fmt.Println()
	fmt.Println("  Keys: r gen-types + restart API + refresh view · R full restart (API + Vite) · q quit")
	fmt.Println("        (r/R skip while a reload is in progress; domain tip issues are printed after startup)")
	if specAutoReloadOn {
		fmt.Println("  Spec auto-reload: on (saving app YAML regenerates types, restarts API, refreshes view)")
	} else {
		fmt.Println("  Spec auto-reload: off (press r for gen-types + API restart, or make dev SPEC_AUTO_RELOAD=1)")
	}
	if autoReloadOn {
		fmt.Println("  Browser auto-reload: on (view refreshes when the API restarts)")
	}
	fmt.Println()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	var mu sync.Mutex
	var reloadMu sync.Mutex
	var reloadBusy bool
	var reloadDone chan struct{}
	var reloadCancel context.CancelFunc
	var reloadCancelable bool
	var serverCmd, viteCmd, docsCmd *devProc

	beginReload := func(parent context.Context, cancelable bool) (context.Context, <-chan struct{}, bool) {
		reloadMu.Lock()
		defer reloadMu.Unlock()
		if reloadBusy {
			return nil, reloadDone, false
		}
		opCtx, cancel := context.WithCancel(parent)
		reloadBusy = true
		reloadDone = make(chan struct{})
		reloadCancel = cancel
		reloadCancelable = cancelable
		return opCtx, reloadDone, true
	}
	endReload := func() {
		reloadMu.Lock()
		if reloadCancel != nil {
			reloadCancel()
			reloadCancel = nil
		}
		if reloadDone != nil {
			close(reloadDone)
			reloadDone = nil
		}
		reloadBusy = false
		reloadCancelable = false
		reloadMu.Unlock()
	}
	cancelActiveReload := func() bool {
		reloadMu.Lock()
		defer reloadMu.Unlock()
		if !reloadBusy || !reloadCancelable || reloadCancel == nil {
			return false
		}
		reloadCancel()
		return true
	}

	devChildEnv := func() []string {
		env := append([]string(nil), os.Environ()...)
		env = append(env, "KaizenGo_DEV=1")
		if autoReloadOn {
			env = append(env, "KaizenGo_DEV_AUTO_RELOAD=1")
		}
		return env
	}

	start := func(opCtx context.Context, name string, slot **devProc, startFn func() (*exec.Cmd, error)) error {
		mu.Lock()
		defer mu.Unlock()
		stopLocked(slot)
		if opCtx != nil && opCtx.Err() != nil {
			return opCtx.Err()
		}
		cmd, err := startFn()
		if err != nil {
			return err
		}
		proc := &devProc{cmd: cmd, done: make(chan struct{})}
		*slot = proc
		go func() {
			err := cmd.Wait()
			close(proc.done)
			if ctx.Err() != nil {
				return
			}
			mu.Lock()
			defer mu.Unlock()
			if *slot == proc {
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

	startServer := func(opCtx context.Context) error {
		return start(opCtx, "server", &serverCmd, func() (*exec.Cmd, error) {
			cmd := exec.Command("go", "run", "./cmd/server")
			cmd.Dir = root
			cmd.Env = devChildEnv()
			cmd.Stdout = os.Stdout
			cmd.Stderr = os.Stderr
			cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
			if err := cmd.Start(); err != nil {
				return nil, err
			}
			return cmd, nil
		})
	}

	spaDir := filepath.Join(root, "internal", "spa")
	startVite := func(opCtx context.Context) error {
		return start(opCtx, "vite", &viteCmd, func() (*exec.Cmd, error) {
			cmd := exec.Command("npm", "run", "dev")
			cmd.Dir = spaDir
			cmd.Env = devChildEnv()
			cmd.Stdout = os.Stdout
			cmd.Stderr = os.Stderr
			cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
			if err := cmd.Start(); err != nil {
				return nil, err
			}
			return cmd, nil
		})
	}

	startDocs := func(opCtx context.Context) error {
		if *noDocs {
			return nil
		}
		return start(opCtx, "docs", &docsCmd, func() (*exec.Cmd, error) {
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

	if err := startServer(ctx); err != nil {
		return fmt.Errorf("server: %w", err)
	}
	if err := startVite(ctx); err != nil {
		return fmt.Errorf("vite: %w", err)
	}
	if err := startDocs(ctx); err != nil {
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

	reloadShell := func(opCtx context.Context) {
		fmt.Fprintln(os.Stderr, "\n[dev] refreshing view (browser)…")
		req, err := http.NewRequestWithContext(
			opCtx,
			http.MethodPost,
			"http://127.0.0.1:5173"+viteDevViewReloadPath,
			nil,
		)
		if err != nil {
			if opCtx.Err() == nil {
				fmt.Fprintf(os.Stderr, "[dev] shell refresh failed: %v\n", err)
			}
			return
		}
		client := &http.Client{Timeout: 3 * time.Second}
		resp, err := client.Do(req)
		if err != nil {
			if opCtx.Err() == nil {
				fmt.Fprintf(os.Stderr, "[dev] shell refresh failed: %v\n", err)
			}
			return
		}
		_ = resp.Body.Close()
		if resp.StatusCode != http.StatusNoContent {
			fmt.Fprintf(os.Stderr, "[dev] shell refresh: unexpected status %s\n", resp.Status)
		}
	}

	waitDevPlatform := func(opCtx context.Context) (*devPlatformStatus, bool, bool) {
		// `/dev/platform` builds the full platform on first hit (can take >10s).
		// Never put a short per-request timeout on it: canceling the request kills
		// the server-side singleflight build and starts over on the next poll.
		readyCtx, cancelReady := context.WithTimeout(opCtx, 2*time.Minute)
		defer cancelReady()
		client := &http.Client{}
		var lastErr string
		for readyCtx.Err() == nil {
			if opCtx.Err() != nil {
				return nil, false, true
			}
			req, err := http.NewRequestWithContext(
				readyCtx,
				http.MethodGet,
				"http://127.0.0.1:8080/dev/platform",
				nil,
			)
			if err != nil {
				return nil, false, true
			}
			resp, err := client.Do(req)
			if err != nil {
				if opCtx.Err() != nil {
					return nil, false, true
				}
				lastErr = err.Error()
				select {
				case <-opCtx.Done():
					return nil, false, true
				case <-readyCtx.Done():
					break
				case <-time.After(200 * time.Millisecond):
				}
				continue
			}
			body, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<10))
			_ = resp.Body.Close()
			var st devPlatformStatus
			if len(body) > 0 {
				_ = json.Unmarshal(body, &st)
			}
			if resp.StatusCode == http.StatusOK && st.OK {
				return &st, true, false
			}
			if st.Error != "" {
				lastErr = st.Error
			} else if resp.StatusCode != http.StatusOK {
				lastErr = fmt.Sprintf("HTTP %s", resp.Status)
				if len(body) > 0 && len(body) < 200 {
					lastErr = string(body)
				}
			}
			select {
			case <-opCtx.Done():
				return nil, false, true
			case <-readyCtx.Done():
			case <-time.After(200 * time.Millisecond):
			}
		}
		if opCtx.Err() != nil {
			return nil, false, true
		}
		if lastErr != "" {
			fmt.Fprintf(os.Stderr, "[dev] platform not ready: %s\n", lastErr)
		} else {
			fmt.Fprintln(os.Stderr, "[dev] platform not ready: timed out waiting for API")
		}
		return nil, false, false
	}

	printDomainWarnings := func(st *devPlatformStatus) {
		if st == nil || len(st.Warnings) == 0 {
			return
		}
		fmt.Fprintln(os.Stderr, "[dev] dynamic domain issues (code on disk may be fine; the DB tip is blocked):")
		for _, w := range st.Warnings {
			line := w.App
			if w.Error != "" {
				line += ": " + w.Error
			}
			if w.RebaseStatus != "" {
				line += fmt.Sprintf(" [rebase=%s", w.RebaseStatus)
				if w.ConflictCount > 0 {
					line += fmt.Sprintf(", conflicts=%d", w.ConflictCount)
				}
				line += "]"
			}
			fmt.Fprintln(os.Stderr, "       ", line)
		}
		fmt.Fprintln(os.Stderr, "[dev] resolve in App Manager or web terminal: domain rebase <app> --force")
	}

	finishReload := func(opCtx context.Context, reloadBrowser bool) {
		defer endReload()
		st, ok, canceled := waitDevPlatform(opCtx)
		if canceled {
			return
		}
		if !ok {
			fmt.Fprintln(os.Stderr, "[dev] reload stopped — fix the error above, then press r or R (server may still be running)")
			return
		}
		printDomainWarnings(st)
		if reloadBrowser {
			reloadShell(opCtx)
		}
	}

	reloadPlatform := func(parent context.Context, quietBusy bool) (bool, <-chan struct{}) {
		opCtx, wait, started := beginReload(parent, true)
		if !started {
			if !quietBusy {
				fmt.Fprintln(os.Stderr, "[dev] reload already in progress (ignored)")
			}
			return false, wait
		}
		fmt.Fprintln(os.Stderr, "\n[dev] generating types…")
		if err := generateAppTypesContext(opCtx, nil, false); err != nil {
			canceled := opCtx.Err() != nil
			endReload()
			if canceled {
				return true, wait
			}
			fmt.Fprintf(os.Stderr, "[dev] generate failed: %v\n", err)
			fmt.Fprintln(os.Stderr, "[dev] API left running (fix the spec and press r)")
			return true, wait
		}
		if opCtx.Err() != nil {
			endReload()
			return true, wait
		}
		fmt.Fprintln(os.Stderr, "[dev] reloading platform (API)…")
		if err := startServer(opCtx); err != nil {
			canceled := opCtx.Err() != nil
			endReload()
			if canceled {
				return true, wait
			}
			fmt.Fprintf(os.Stderr, "[dev] platform reload failed: %v\n", err)
			return true, wait
		}
		if opCtx.Err() != nil {
			endReload()
			return true, wait
		}
		go finishReload(opCtx, true)
		return true, wait
	}

	if specAutoReloadOn {
		specChanged := make(chan struct{}, 1)
		watchCtx, stopWatch := context.WithCancel(ctx)
		defer stopWatch()
		go watchAppYAML(watchCtx, root, 250*time.Millisecond, 400*time.Millisecond, func() {
			select {
			case specChanged <- struct{}{}:
			default:
			}
		})
		go func() {
			var active <-chan struct{}
			pending := false
			startReload := func() {
				done := make(chan struct{})
				active = done
				go func() {
					defer close(done)
					fmt.Fprintln(os.Stderr, "\n[dev] app YAML changed — regenerating types + reloading API…")
					handled, wait := reloadPlatform(ctx, true)
					for !handled {
						if cancelActiveReload() {
							fmt.Fprintln(os.Stderr, "\n[dev] changed again — canceling current reload…")
						}
						select {
						case <-ctx.Done():
							return
						case <-wait:
						}
						handled, wait = reloadPlatform(ctx, true)
					}
					select {
					case <-wait:
					case <-ctx.Done():
						cancelActiveReload()
						<-wait
					}
				}()
			}
			for {
				if pending && active == nil {
					pending = false
					startReload()
				}
				select {
				case <-ctx.Done():
					cancelActiveReload()
					return
				case <-specChanged:
					pending = true
					if cancelActiveReload() {
						fmt.Fprintln(os.Stderr, "\n[dev] changed again — canceling current reload…")
					}
				case <-active:
					active = nil
				}
			}
		}()
	}

	restartDev := func() {
		opCtx, _, started := beginReload(ctx, false)
		if !started {
			fmt.Fprintln(os.Stderr, "[dev] reload already in progress (ignored)")
			return
		}
		fmt.Fprintln(os.Stderr, "\n[dev] full restart (generate + API + Vite)…")
		if err := generateAppTypesContext(opCtx, nil, false); err != nil {
			canceled := opCtx.Err() != nil
			endReload()
			if canceled {
				return
			}
			fmt.Fprintf(os.Stderr, "[dev] generate failed: %v\n", err)
			fmt.Fprintln(os.Stderr, "[dev] fix the spec and press R again")
			return
		}
		if opCtx.Err() != nil {
			endReload()
			return
		}
		mu.Lock()
		stopLocked(&serverCmd)
		stopLocked(&viteCmd)
		stopLocked(&docsCmd)
		mu.Unlock()
		if err := startServer(opCtx); err != nil {
			canceled := opCtx.Err() != nil
			endReload()
			if canceled {
				return
			}
			fmt.Fprintf(os.Stderr, "[dev] server start failed: %v\n", err)
			return
		}
		if err := startVite(opCtx); err != nil {
			canceled := opCtx.Err() != nil
			endReload()
			if canceled {
				return
			}
			fmt.Fprintf(os.Stderr, "[dev] vite start failed: %v\n", err)
			return
		}
		if err := startDocs(opCtx); err != nil {
			fmt.Fprintf(os.Stderr, "[dev] docs start failed: %v\n", err)
		}
		if opCtx.Err() != nil {
			endReload()
			return
		}
		go finishReload(opCtx, true)
	}

	waitChild := func(proc *devProc) {
		if proc != nil {
			<-proc.done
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
			_, _ = reloadPlatform(ctx, false)
		case 'R':
			restartDev()
		}
	}
	return nil
}

func stopLocked(slot **devProc) {
	proc := *slot
	if proc == nil {
		return
	}
	*slot = nil
	cmd := proc.cmd
	if cmd == nil || cmd.Process == nil {
		return
	}
	pgid, err := syscall.Getpgid(cmd.Process.Pid)
	if err == nil {
		_ = syscall.Kill(-pgid, syscall.SIGTERM)
	} else {
		_ = cmd.Process.Signal(syscall.SIGTERM)
	}
	select {
	case <-proc.done:
	case <-time.After(5 * time.Second):
		if pgid, err := syscall.Getpgid(cmd.Process.Pid); err == nil {
			_ = syscall.Kill(-pgid, syscall.SIGKILL)
		} else {
			_ = cmd.Process.Kill()
		}
		<-proc.done
	}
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
