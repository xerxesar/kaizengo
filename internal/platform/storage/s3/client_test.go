package s3

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	pstorage "kaizengo/internal/platform/storage"
)

type fakeS3 struct {
	mu     sync.Mutex
	bucket bool
	objs   map[string][]byte
	types  map[string]string
	head   int
	puts   int
}

func (f *fakeS3) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Header.Get("Authorization") == "" || !strings.HasPrefix(r.Header.Get("Authorization"), "AWS4-HMAC-SHA256 ") {
		http.Error(w, "missing auth", http.StatusUnauthorized)
		return
	}
	if r.Header.Get("X-Amz-Date") == "" || r.Header.Get("X-Amz-Content-Sha256") == "" {
		http.Error(w, "missing amz headers", http.StatusBadRequest)
		return
	}
	path := r.URL.Path
	if path == "/test-bucket" || path == "/prefix/test-bucket" {
		switch r.Method {
		case http.MethodHead:
			f.head++
			if !f.bucket {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			w.WriteHeader(http.StatusOK)
		case http.MethodPut:
			f.puts++
			f.bucket = true
			w.WriteHeader(http.StatusOK)
		default:
			http.Error(w, "bad method", http.StatusMethodNotAllowed)
		}
		return
	}
	prefix := "/test-bucket/"
	if strings.HasPrefix(path, "/prefix/") {
		prefix = "/prefix/test-bucket/"
	}
	if !strings.HasPrefix(path, prefix) {
		http.Error(w, "no bucket", http.StatusNotFound)
		return
	}
	key := strings.TrimPrefix(path, prefix)
	if !f.bucket {
		http.Error(w, "no bucket", http.StatusNotFound)
		return
	}
	switch r.Method {
	case http.MethodPut:
		body, _ := io.ReadAll(r.Body)
		if got, want := r.Header.Get("X-Amz-Content-Sha256"), sha256Hex(body); got != want {
			http.Error(w, fmt.Sprintf("payload hash %s != %s", got, want), http.StatusBadRequest)
			return
		}
		f.objs[key] = body
		f.types[key] = r.Header.Get("Content-Type")
		w.Header().Set("ETag", `"etag-123"`)
		w.WriteHeader(http.StatusOK)
	case http.MethodGet, http.MethodHead:
		body, ok := f.objs[key]
		if !ok {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", f.types[key])
		w.Header().Set("Content-Length", fmt.Sprint(len(body)))
		w.Header().Set("ETag", `"etag-123"`)
		w.Header().Set("Last-Modified", "Mon, 02 Jan 2006 15:04:05 GMT")
		w.WriteHeader(http.StatusOK)
		if r.Method == http.MethodGet {
			_, _ = w.Write(body)
		}
	case http.MethodDelete:
		delete(f.objs, key)
		delete(f.types, key)
		w.WriteHeader(http.StatusNoContent)
	default:
		http.Error(w, "bad method", http.StatusMethodNotAllowed)
	}
}

func newTestClient(t *testing.T, endpoint func(string) string) (*Client, *fakeS3) {
	t.Helper()
	fake := &fakeS3{objs: map[string][]byte{}, types: map[string]string{}}
	srv := httptest.NewServer(fake)
	t.Cleanup(srv.Close)
	cfg := pstorage.Config{
		Endpoint:  endpoint(srv.URL),
		Region:    "us-east-1",
		Bucket:    "test-bucket",
		AccessKey: "test-access",
		SecretKey: "test-secret",
	}
	c, err := New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	fixed := time.Date(2026, 12, 29, 10, 11, 12, 0, time.UTC)
	c.now = func() time.Time { return fixed }
	return c, fake
}

func TestEnsureBucketCreatesMissingBucket(t *testing.T) {
	c, fake := newTestClient(t, func(base string) string { return base })
	if err := c.EnsureBucket(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err := c.EnsureBucket(context.Background()); err != nil {
		t.Fatal(err)
	}
	fake.mu.Lock()
	defer fake.mu.Unlock()
	if !fake.bucket || fake.head != 2 || fake.puts != 1 {
		t.Fatalf("bucket=%v head=%d puts=%d", fake.bucket, fake.head, fake.puts)
	}
}

func TestBucketOperations(t *testing.T) {
	var mu sync.Mutex
	buckets := map[string]bool{"alpha": true}
	requests := []string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		requests = append(requests, r.Method+" "+r.URL.Path)
		if r.URL.Path == "/" || r.URL.Path == "" {
			if r.Method != http.MethodGet {
				http.Error(w, "method", http.StatusMethodNotAllowed)
				return
			}
			fmt.Fprint(w, `<ListAllMyBucketsResult><Buckets><Bucket><Name>alpha</Name></Bucket><Bucket><Name>beta</Name></Bucket></Buckets></ListAllMyBucketsResult>`)
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		switch r.Method {
		case http.MethodHead:
			if buckets[name] {
				w.WriteHeader(http.StatusOK)
			} else {
				w.WriteHeader(http.StatusNotFound)
			}
		case http.MethodPut:
			if buckets[name] {
				w.WriteHeader(http.StatusConflict)
				return
			}
			buckets[name] = true
			w.WriteHeader(http.StatusOK)
		case http.MethodDelete:
			if !buckets[name] {
				w.WriteHeader(http.StatusNotFound)
				return
			}
			delete(buckets, name)
			w.WriteHeader(http.StatusNoContent)
		default:
			http.Error(w, "method", http.StatusMethodNotAllowed)
		}
	}))
	defer srv.Close()
	c, err := New(pstorage.Config{
		Endpoint: srv.URL, Region: "us-east-1", Bucket: "test-bucket",
		AccessKey: "test-access", SecretKey: "test-secret",
	})
	if err != nil {
		t.Fatal(err)
	}
	names, err := c.ListBuckets(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(names) != 2 || names[0] != "alpha" || names[1] != "beta" {
		t.Fatalf("buckets = %v", names)
	}
	if err := c.CreateBucket(context.Background(), "new-bucket"); err != nil {
		t.Fatal(err)
	}
	if err := c.CreateBucket(context.Background(), "new-bucket"); !errors.Is(err, pstorage.ErrAlreadyExists) {
		t.Fatalf("duplicate create err = %v", err)
	}
	if err := c.DeleteBucket(context.Background(), "alpha"); err != nil {
		t.Fatal(err)
	}
	if err := c.DeleteBucket(context.Background(), "alpha"); !errors.Is(err, pstorage.ErrNotFound) {
		t.Fatalf("missing delete err = %v", err)
	}
	if got := c.ForBucket("other").Bucket(); got != "other" {
		t.Fatalf("ForBucket Bucket() = %q", got)
	}
}

func TestPutGetHeadDelete(t *testing.T) {
	c, _ := newTestClient(t, func(base string) string { return base })
	ctx := context.Background()
	if err := c.EnsureBucket(ctx); err != nil {
		t.Fatal(err)
	}
	key := "orgs/org-1/storage/file with space.txt"
	obj, err := c.Put(ctx, key, strings.NewReader("hello s3"), "text/plain", 1024)
	if err != nil {
		t.Fatal(err)
	}
	if obj.Size != 8 || obj.ContentType != "text/plain" || obj.ETag != `"etag-123"` {
		t.Fatalf("unexpected object: %+v", obj)
	}

	body, got, err := c.Get(ctx, key)
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := io.ReadAll(body)
	_ = body.Close()
	if string(raw) != "hello s3" {
		t.Fatalf("body = %q", raw)
	}
	if got.ContentType != "text/plain" || got.Size != 8 {
		t.Fatalf("get object = %+v", got)
	}

	head, err := c.Head(ctx, key)
	if err != nil {
		t.Fatal(err)
	}
	if head.Size != 8 || head.ETag != `"etag-123"` {
		t.Fatalf("head object = %+v", head)
	}

	if err := c.Delete(ctx, key); err != nil {
		t.Fatal(err)
	}
	if _, _, err := c.Get(ctx, key); !errors.Is(err, pstorage.ErrNotFound) {
		t.Fatalf("expected not found after delete, got %v", err)
	}
	if _, err := c.Head(ctx, key); !errors.Is(err, pstorage.ErrNotFound) {
		t.Fatalf("expected head not found, got %v", err)
	}
	if err := c.Delete(ctx, key); err != nil {
		t.Fatalf("delete missing should be idempotent: %v", err)
	}
}

func TestPutRespectsMaxBytes(t *testing.T) {
	c, _ := newTestClient(t, func(base string) string { return base })
	_, err := c.Put(context.Background(), "k", strings.NewReader("0123456789"), "text/plain", 5)
	if !errors.Is(err, pstorage.ErrTooLarge) {
		t.Fatalf("err = %v, want ErrTooLarge", err)
	}
}

func TestEndpointBasePath(t *testing.T) {
	c, _ := newTestClient(t, func(base string) string { return base + "/prefix" })
	ctx := context.Background()
	if err := c.EnsureBucket(ctx); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Put(ctx, "a/b.txt", strings.NewReader("x"), "text/plain", 10); err != nil {
		t.Fatal(err)
	}
	body, _, err := c.Get(ctx, "a/b.txt")
	if err != nil {
		t.Fatal(err)
	}
	defer body.Close()
	raw, _ := io.ReadAll(body)
	if string(raw) != "x" {
		t.Fatalf("body = %q", raw)
	}
}

func TestSigV4MatchesBotocoreVector(t *testing.T) {
	bodyHash := sha256Hex([]byte("hello s3"))
	creq := canonicalRequest("PUT", "/test-bucket/orgs/org-1/storage/a.pdf", "", map[string]string{
		"content-type":         "text/plain",
		"host":                 "localhost:8333",
		"x-amz-content-sha256": bodyHash,
		"x-amz-date":           "20261229T101112Z",
	}, bodyHash)
	scope := credentialScope("20261229", "us-east-1", "s3")
	sts := stringToSign("20261229T101112Z", scope, creq)
	got := signature("test-secret", "20261229", "us-east-1", "s3", sts)
	const want = "54ed397d193837b911e3c39e2ed2e4efb604e9cb44235360a09c93ad8a9a1ecc"
	if got != want {
		t.Fatalf("put signature = %s, want %s\ncanonical request:\n%s", got, want, creq)
	}

	c, err := New(pstorage.Config{
		Endpoint: "http://localhost:8333", Region: "us-east-1", Bucket: "test-bucket",
		AccessKey: "test-access", SecretKey: "test-secret",
	})
	if err != nil {
		t.Fatal(err)
	}
	c.now = func() time.Time {
		return time.Date(2026, 12, 29, 10, 11, 12, 0, time.UTC)
	}
	raw, _, err := c.PresignGet(context.Background(), "orgs/org-1/storage/a.pdf", 5*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	const wantURL = "http://localhost:8333/test-bucket/orgs/org-1/storage/a.pdf?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=test-access%2F20261229%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20261229T101112Z&X-Amz-Expires=300&X-Amz-Signature=01290f3b4cd3dd2740699d7a7ea3f153c4e9b5b1d3af6879f07485589f41ae57&X-Amz-SignedHeaders=host"
	if raw != wantURL {
		t.Fatalf("presign url = %s\nwant          %s", raw, wantURL)
	}
}

func TestPresignGet(t *testing.T) {
	c, _ := newTestClient(t, func(base string) string { return base })
	raw, expires, err := c.PresignGet(context.Background(), "orgs/org/a.pdf", 5*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	if got := q.Get("X-Amz-Algorithm"); got != "AWS4-HMAC-SHA256" {
		t.Fatalf("algorithm = %q", got)
	}
	if got := q.Get("X-Amz-Credential"); !strings.HasPrefix(got, "test-access/20261229/us-east-1/s3/aws4_request") {
		t.Fatalf("credential = %q", got)
	}
	if got := q.Get("X-Amz-Date"); got != "20261229T101112Z" {
		t.Fatalf("date = %q", got)
	}
	if got := q.Get("X-Amz-Expires"); got != "300" {
		t.Fatalf("expires = %q", got)
	}
	if got := q.Get("X-Amz-SignedHeaders"); got != "host" {
		t.Fatalf("signed headers = %q", got)
	}
	if len(q.Get("X-Amz-Signature")) != 64 {
		t.Fatalf("signature = %q", q.Get("X-Amz-Signature"))
	}
	if u.Path != "/test-bucket/orgs/org/a.pdf" {
		t.Fatalf("path = %q", u.Path)
	}
	if !expires.Equal(time.Date(2026, 12, 29, 10, 16, 12, 0, time.UTC)) {
		t.Fatalf("expires = %v", expires)
	}
	raw2, _, err := c.PresignGet(context.Background(), "orgs/org/a.pdf", 5*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	if raw != raw2 {
		t.Fatal("presign output should be deterministic for a fixed clock")
	}
}
