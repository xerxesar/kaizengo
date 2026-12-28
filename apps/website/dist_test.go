package website

import (
	"archive/zip"
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func buildZip(t *testing.T, files map[string]string) *zip.Reader {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, content := range files {
		w, err := zw.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := w.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	zr, err := zip.NewReader(bytes.NewReader(buf.Bytes()), int64(buf.Len()))
	if err != nil {
		t.Fatal(err)
	}
	return zr
}

func TestExtractZipAndNormalizeSingleTopFolder(t *testing.T) {
	dir := t.TempDir()
	zr := buildZip(t, map[string]string{
		"dist/index.html":       "<!doctype html><h1>Site</h1>",
		"dist/assets/app.js":    "console.log('hi')",
		"__MACOSX/._index.html": "junk",
	})
	files, total, err := extractZip(zr, dir)
	if err != nil {
		t.Fatal(err)
	}
	if files != 2 || total <= 0 {
		t.Fatalf("files=%d total=%d", files, total)
	}
	root, err := normalizeDistRoot(dir)
	if err != nil {
		t.Fatal(err)
	}
	if root != filepath.Join(dir, "dist") {
		t.Fatalf("root = %q", root)
	}
	if _, err := os.Stat(filepath.Join(root, "index.html")); err != nil {
		t.Fatalf("index.html missing: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "assets", "app.js")); err != nil {
		t.Fatalf("asset missing: %v", err)
	}
}

func TestExtractZipRejectsMissingIndex(t *testing.T) {
	dir := t.TempDir()
	zr := buildZip(t, map[string]string{"readme.txt": "hello"})
	if _, _, err := extractZip(zr, dir); err != nil {
		t.Fatal(err)
	}
	if _, err := normalizeDistRoot(dir); err == nil {
		t.Fatal("expected error when index.html is missing")
	}
}

func TestPathInside(t *testing.T) {
	base := filepath.Join(t.TempDir(), "site")
	if !pathInside(base, filepath.Join(base, "assets", "app.js")) {
		t.Fatal("child path should be inside")
	}
	if pathInside(base, filepath.Join(base, "..", "other")) {
		t.Fatal("traversal path must not be inside")
	}
}
