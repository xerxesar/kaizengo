package module

import (
	"net/http"
	"os"
	"strings"
)

// DevMode is true when KaizenGo_DEV is set (kaizengo dev / make dev).
func DevMode() bool {
	v := strings.TrimSpace(os.Getenv("KaizenGo_DEV"))
	return v == "1" || strings.EqualFold(v, "true")
}

// DevAutoReload is true when KaizenGo_DEV_AUTO_RELOAD is set (make dev DEV_AUTO_RELOAD=1).
func DevAutoReload() bool {
	v := strings.TrimSpace(os.Getenv("KaizenGo_DEV_AUTO_RELOAD"))
	return v == "1" || strings.EqualFold(v, "true")
}

// DevReloadSSE holds until the client disconnects (server restart → browser reload).
func DevReloadSSE(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	fl, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	fl.Flush()
	<-r.Context().Done()
}

// DevReloadScript is injected into the shell HTML when DevAutoReload is enabled.
const DevReloadScript = `<script>
(() => {
  let connected = false;
  const connect = () => {
    const es = new EventSource('/__kaizengo_dev/reload-sse');
    es.onopen = () => {
      connected = true;
    };
    es.onerror = () => {
      es.close();
      const wasConnected = connected;
      connected = false;
      const tick = () =>
        fetch('/health', { cache: 'no-store' })
          .then((r) => {
            if (!r.ok) throw new Error('not ready');
          })
          .then(() => {
            if (wasConnected) {
              window.dispatchEvent(new Event('kaizengo:app-updated'));
            }
            connect();
          })
          .catch(() => setTimeout(tick, 400));
      tick();
    };
  };
  connect();
})();
</script>`
