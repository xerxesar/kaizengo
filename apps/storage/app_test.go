package storage

import (
	"strings"
	"testing"

	"kaizengo/internal/domain/appspec"
	"kaizengo/internal/runtime/engine"
)

func TestStorageSpec(t *testing.T) {
	spec, err := appspec.LoadFile("app.yaml")
	if err != nil {
		t.Fatal(err)
	}
	if len(spec.Provides) != 1 || spec.Provides[0] != "storage.files" {
		t.Fatalf("provides = %v", spec.Provides)
	}
	if !spec.AutoInstall {
		t.Fatal("storage app should auto-install")
	}
	if len(spec.Models) != 1 || spec.Models[0].Name != "file" || !spec.Models[0].Internal {
		t.Fatalf("models = %+v", spec.Models)
	}
	fields := map[string]appspec.FieldSpec{}
	for _, f := range spec.Models[0].Fields {
		fields[f.Name] = f
	}
	for _, name := range []string{
		"key", "bucket", "app", "name", "mimeType", "size", "etag", "visibility", "metadata",
		"ownerApp", "ownerModel", "ownerRecordId", "url", "publicUrl",
	} {
		if _, ok := fields[name]; !ok {
			t.Fatalf("file field %q missing", name)
		}
	}
	if fields["url"].Stored() || fields["publicUrl"].Stored() {
		t.Fatal("url/publicUrl should be computed on read, not stored")
	}
	views := map[string]bool{}
	for _, view := range spec.Views {
		views[view.Name] = true
	}
	for _, name := range []string{"FileGallery", "FileList", "FileForm", "UploadFile"} {
		if !views[name] {
			t.Fatalf("view %q missing", name)
		}
	}
	if len(spec.Commands) != 2 || len(spec.Queries) != 2 {
		t.Fatalf("queries=%+v commands=%+v", spec.Queries, spec.Commands)
	}
}

func TestOwnerFromValues(t *testing.T) {
	owner, ok, err := ownerFromValues("", "sample", "rec-1", "mines")
	if err != nil || !ok || owner.App != "mines" || owner.Model != "sample" || owner.RecordID != "rec-1" {
		t.Fatalf("owner=%+v ok=%v err=%v", owner, ok, err)
	}
	if _, ok, err := ownerFromValues("", "", "", ""); err != nil || ok {
		t.Fatalf("empty owner should be ignored: ok=%v err=%v", ok, err)
	}
	if _, _, err := ownerFromValues("", "sample", "", "mines"); err == nil {
		t.Fatal("partial owner should fail")
	}
}

func TestStorageHelperFunctions(t *testing.T) {
	if got := sanitizeApp(" My-App!! "); got != "my-app" {
		t.Fatalf("sanitizeApp = %q", got)
	}
	if got := sanitizeFileName(`..\secret/my report.pdf`); got != "my-report.pdf" {
		t.Fatalf("sanitizeFileName = %q", got)
	}
	key := objectKey("kaizen", "org-1", "forms", "My Report.PDF")
	if !strings.HasPrefix(key, "kaizen/orgs/org-1/forms/") || !strings.HasSuffix(key, "-My-Report.pdf") {
		t.Fatalf("key = %q", key)
	}
	if strings.Contains(key, "..") {
		t.Fatalf("key contains traversal: %q", key)
	}
	meta := decodeMetadata(`{"source":"test"}`)
	if meta["source"] != "test" {
		t.Fatalf("metadata = %#v", meta)
	}
	if decodeMetadata("not-json") != nil {
		t.Fatal("invalid metadata should decode to nil")
	}
}

func TestFileHookURLs(t *testing.T) {
	hc := engine.HookContext{
		Fields: engine.Record{"id": "file-1", "visibility": "private"},
		Record: engine.Record{},
	}
	url, err := computeURL(hc)
	if err != nil || url != "/api/storage/files/file-1" {
		t.Fatalf("url = %v, err = %v", url, err)
	}
	pub, err := computePublicURL(hc)
	if err != nil || pub != "" {
		t.Fatalf("private publicUrl = %v, err = %v", pub, err)
	}
	hc.Fields["visibility"] = "public"
	pub, err = computePublicURL(hc)
	if err != nil || pub != "/api/storage/public/file-1" {
		t.Fatalf("public publicUrl = %v, err = %v", pub, err)
	}
}
