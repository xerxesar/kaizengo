package module

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path"
	"strings"
	"time"
)

const ViteDevOrigin = "http://127.0.0.1:5173"

// SPADevProxy forwards /app to the Vite dev server so :8080 serves live UI.
// It dials both IPv4 and IPv6 loopback — Node often binds only ::1 for localhost.
func SPADevProxy(origin string) http.Handler {
	if strings.TrimSpace(origin) == "" {
		origin = ViteDevOrigin
	}
	target, err := url.Parse(origin)
	if err != nil {
		panic(err)
	}
	port := target.Port()
	if port == "" {
		port = "5173"
	}
	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.Transport = &http.Transport{
		Proxy: http.ProxyFromEnvironment,
		DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
			d := net.Dialer{Timeout: 500 * time.Millisecond}
			var last error
			for _, addr := range []string{
				net.JoinHostPort("127.0.0.1", port),
				net.JoinHostPort("::1", port),
			} {
				c, err := d.DialContext(ctx, "tcp", addr)
				if err == nil {
					return c, nil
				}
				last = err
			}
			if last == nil {
				last = fmt.Errorf("vite not reachable on :%s", port)
			}
			return nil, last
		},
		ForceAttemptHTTP2:     false,
		MaxIdleConns:          32,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   5 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
	}
	proxy.ErrorHandler = func(w http.ResponseWriter, _ *http.Request, err error) {
		http.Error(w, "Vite shell is not running on "+origin+"\n"+err.Error(), http.StatusBadGateway)
	}
	return proxy
}

// Health responds with a plain-text ok for load balancers and probes.
func Health(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain")
	w.WriteHeader(http.StatusOK)
	fmt.Fprint(w, "ok")
}

// SPA serves a Vite-built SPA from dir, with index.html fallback for client routes.
// When devReload is true, index responses include a script that reloads after API restart.
func SPA(dir string, devReload bool) http.Handler {
	root := http.Dir(dir)
	fileServer := http.FileServer(root)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upath := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if upath == "" || upath == "." {
			serveIndex(w, r, dir, devReload)
			return
		}

		f, err := root.Open(upath)
		if err != nil {
			if os.IsNotExist(err) {
				serveIndex(w, r, dir, devReload)
				return
			}
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		defer f.Close()

		stat, err := f.Stat()
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		if stat.IsDir() {
			if _, err := root.Open(path.Join(upath, "index.html")); err != nil {
				serveIndex(w, r, dir, devReload)
				return
			}
		}

		fileServer.ServeHTTP(w, r)
	})
}

func serveIndex(w http.ResponseWriter, r *http.Request, dir string, devReload bool) {
	if !devReload {
		http.ServeFile(w, r, path.Join(dir, "index.html"))
		return
	}
	b, err := os.ReadFile(path.Join(dir, "index.html"))
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	html := string(b)
	if i := strings.LastIndex(html, "</body>"); i >= 0 {
		html = html[:i] + devReloadScript + html[i:]
	} else {
		html += devReloadScript
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(html))
}
