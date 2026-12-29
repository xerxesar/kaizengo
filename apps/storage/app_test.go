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
	models := map[string]appspec.ModelSpec{}
	for _, m := range spec.Models {
		if !m.Internal {
			t.Fatalf("model %q should be internal", m.Name)
		}
		models[m.Name] = m
	}
	for _, name := range []string{"bucket", "folder", "file"} {
		if _, ok := models[name]; !ok {
			t.Fatalf("model %q missing", name)
		}
	}
	fields := map[string]appspec.FieldSpec{}
	for _, f := range models["file"].Fields {
		fields[f.Name] = f
	}
	for _, name := range []string{
		"key", "bucket", "folderId", "folderPath", "app", "name", "mimeType", "size", "etag", "visibility", "metadata",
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
	for _, name := range []string{
		"FileGallery", "FileList", "FileListPage", "FileForm", "UploadFile",
		"BucketList", "BucketForm", "FolderTree",
		"StorageSettings",
	} {
		if !views[name] {
			t.Fatalf("view %q missing", name)
		}
	}
	if len(spec.Commands) != 8 || len(spec.Queries) != 6 {
		t.Fatalf("queries=%d commands=%d", len(spec.Queries), len(spec.Commands))
	}
	for _, name := range []string{"createFolder", "updateFolder"} {
		var found bool
		for _, cmd := range spec.Commands {
			if cmd.Name != name {
				continue
			}
			for _, arg := range cmd.Args {
				if arg.Name == "bucketId" {
					found = true
					if arg.CanonicalType() != appspec.TypeMany2One {
						t.Fatalf("%s bucketId arg type = %q, want many2one (GraphQL ID)", name, arg.Type)
					}
				}
			}
		}
		if !found {
			t.Fatalf("%s bucketId arg missing", name)
		}
	}
	if len(spec.Exports.Components) != 1 || spec.Exports.Components[0].ID != "storage.StorageSettings" {
		t.Fatalf("exports.components = %+v", spec.Exports.Components)
	}
	if len(spec.Exports.Menus) != 1 {
		t.Fatalf("exports.menus = %+v", spec.Exports.Menus)
	}
	menu := spec.Exports.Menus[0]
	if menu.App != "settings" || menu.ID != "storage" || menu.View != "StorageSettings" ||
		menu.Component != "storage.StorageSettings" || menu.LabelKey != "storage.menu.settings" {
		t.Fatalf("settings menu export = %+v", menu)
	}
}

func TestBucketFolderValidation(t *testing.T) {
	for _, tc := range []struct {
		in, want string
		ok       bool
	}{
		{"My-Bucket", "my-bucket", true},
		{"ab", "", false},
		{"bad_name", "", false},
		{"-bad", "", false},
		{"a..b", "", false},
	} {
		got, err := normalizeBucketName(tc.in)
		if (err == nil) != tc.ok || got != tc.want {
			t.Fatalf("normalizeBucketName(%q) = %q, %v; want %q ok=%v", tc.in, got, err, tc.want, tc.ok)
		}
	}
	for _, tc := range []struct {
		in, want string
		ok       bool
	}{
		{"reports/2026", "reports/2026", true},
		{"/team docs/Q1/", "team-docs/Q1", true},
		{"../escape", "", false},
		{"", "", false},
	} {
		got, err := normalizeFolderPath(tc.in)
		if (err == nil) != tc.ok || got != tc.want {
			t.Fatalf("normalizeFolderPath(%q) = %q, %v; want %q ok=%v", tc.in, got, err, tc.want, tc.ok)
		}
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
	key := objectKey("kaizen", "org-1", "forms", "", "My Report.PDF")
	if !strings.HasPrefix(key, "kaizen/orgs/org-1/forms/") || !strings.HasSuffix(key, "-My-Report.pdf") {
		t.Fatalf("key = %q", key)
	}
	if strings.Contains(key, "..") {
		t.Fatalf("key contains traversal: %q", key)
	}
	folderKey := objectKey("kaizen", "org-1", "forms", "reports/2026", "q1.pdf")
	if !strings.HasPrefix(folderKey, "kaizen/orgs/org-1/reports/2026/") {
		t.Fatalf("folder key = %q", folderKey)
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
