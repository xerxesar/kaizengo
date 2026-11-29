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

const devReloadScript = `<script>
(() => {
  const es = new EventSource('/__kaizengo_dev/reload-sse');
  es.onerror = () => {
    es.close();
    const tick = () =>
      fetch('/health', { cache: 'no-store' })
        .then((r) => (r.ok ? location.reload() : setTimeout(tick, 400)))
        .catch(() => setTimeout(tick, 400));
    tick();
  };
})();
</script>`