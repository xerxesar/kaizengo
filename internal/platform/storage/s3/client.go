// Package s3 implements the storage.Backend contract for S3-compatible object
// stores such as SeaweedFS's S3 gateway. It uses a small SigV4 client over
// net/http so uploads/downloads work without extra SDK dependencies.
package s3

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	pstorage "kaizengo/internal/platform/storage"
)

const serviceName = "s3"

type Client struct {
	endpoint  string
	origin    string // scheme://host
	basePath  string // escaped base path without trailing slash (may be empty)
	host      string
	bucket    string
	region    string
	accessKey string
	secretKey string
	http      *http.Client
	now       func() time.Time
}

type statusError struct {
	Method     string
	Path       string
	StatusCode int
	Message    string
}

func (e *statusError) Error() string {
	msg := strings.TrimSpace(e.Message)
	if msg == "" {
		msg = http.StatusText(e.StatusCode)
	}
	return fmt.Sprintf("s3 %s %s: %d %s", e.Method, e.Path, e.StatusCode, msg)
}

func statusCode(err error) int {
	var se *statusError
	if errors.As(err, &se) {
		return se.StatusCode
	}
	return 0
}

// New builds an S3 client from the central storage config.
func New(cfg pstorage.Config) (*Client, error) {
	endpoint := strings.TrimSpace(cfg.Endpoint)
	if endpoint == "" {
		return nil, fmt.Errorf("s3: endpoint is required")
	}
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return nil, fmt.Errorf("s3: invalid endpoint %q", endpoint)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return nil, fmt.Errorf("s3: endpoint scheme must be http or https")
	}
	if u.RawQuery != "" || u.Fragment != "" || u.User != nil {
		return nil, fmt.Errorf("s3: endpoint must not contain credentials, query or fragment")
	}
	bucket := strings.TrimSpace(cfg.Bucket)
	if bucket == "" {
		return nil, fmt.Errorf("s3: bucket is required")
	}
	accessKey := strings.TrimSpace(cfg.AccessKey)
	secretKey := strings.TrimSpace(cfg.SecretKey)
	if accessKey == "" || secretKey == "" {
		return nil, fmt.Errorf("s3: access key and secret key are required")
	}
	region := strings.TrimSpace(cfg.Region)
	if region == "" {
		region = "us-east-1"
	}
	basePath := strings.TrimRight(u.Path, "/")
	if basePath != "" && !strings.HasPrefix(basePath, "/") {
		basePath = "/" + basePath
	}
	if basePath != "" {
		basePath = uriEncode(basePath, false)
	}
	return &Client{
		endpoint:  strings.TrimRight(endpoint, "/"),
		origin:    u.Scheme + "://" + u.Host,
		basePath:  basePath,
		host:      u.Host,
		bucket:    bucket,
		region:    region,
		accessKey: accessKey,
		secretKey: secretKey,
		http:      &http.Client{Timeout: 5 * time.Minute},
		now:       time.Now,
	}, nil
}

func (c *Client) Bucket() string   { return c.bucket }
func (c *Client) Endpoint() string { return c.endpoint }
func (c *Client) Region() string   { return c.region }

// ForBucket returns a backend scoped to another bucket on the same endpoint.
func (c *Client) ForBucket(bucket string) pstorage.Backend {
	copy := *c
	copy.bucket = strings.TrimSpace(bucket)
	return &copy
}

func (c *Client) canonicalPath(key string) string {
	return c.canonicalPathForBucket(c.bucket, key)
}

func (c *Client) canonicalPathForBucket(bucket, key string) string {
	path := c.basePath
	bucket = strings.TrimSpace(bucket)
	if bucket == "" {
		if path == "" {
			return "/"
		}
		return path + "/"
	}
	path += "/" + uriEncode(bucket, true)
	key = strings.TrimPrefix(strings.TrimSpace(key), "/")
	if key != "" {
		path += "/" + uriEncode(key, false)
	}
	return path
}

func (c *Client) send(
	ctx context.Context,
	method, key string,
	query url.Values,
	body io.Reader,
	contentLength int64,
	payloadHash string,
	headers map[string]string,
) (*http.Response, error) {
	return c.sendToBucket(ctx, c.bucket, method, key, query, body, contentLength, payloadHash, headers)
}

func (c *Client) sendToBucket(
	ctx context.Context,
	bucket, method, key string,
	query url.Values,
	body io.Reader,
	contentLength int64,
	payloadHash string,
	headers map[string]string,
) (*http.Response, error) {
	canonicalURI := c.canonicalPathForBucket(bucket, key)
	canonicalQueryStr := canonicalQuery(query)

	now := c.now().UTC()
	amzDate := now.Format("20060102T150405Z")
	date := now.Format("20060102")

	signHeaders := map[string]string{
		"host":                 c.host,
		"x-amz-content-sha256": payloadHash,
		"x-amz-date":           amzDate,
	}
	for k, v := range headers {
		lk := strings.ToLower(strings.TrimSpace(k))
		if lk == "" {
			continue
		}
		signHeaders[lk] = v
	}
	signed, _ := canonicalHeaders(signHeaders)
	creq := canonicalRequest(method, canonicalURI, canonicalQueryStr, signHeaders, payloadHash)
	scope := credentialScope(date, c.region, serviceName)
	sts := stringToSign(amzDate, scope, creq)
	sig := signature(c.secretKey, date, c.region, serviceName, sts)

	rawURL := c.origin + canonicalURI
	if canonicalQueryStr != "" {
		rawURL += "?" + canonicalQueryStr
	}
	req, err := http.NewRequestWithContext(ctx, method, rawURL, body)
	if err != nil {
		return nil, err
	}
	req.URL.RawPath = canonicalURI
	req.Host = c.host
	if body != nil {
		req.ContentLength = contentLength
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	req.Header.Set("X-Amz-Date", amzDate)
	req.Header.Set("X-Amz-Content-Sha256", payloadHash)
	req.Header.Set("Authorization", authorizationHeader(c.accessKey, c.secretKey, c.region, amzDate, date, signed, sig))

	res, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	if res.StatusCode >= 300 {
		defer res.Body.Close()
		raw, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
		return nil, &statusError{
			Method:     method,
			Path:       canonicalURI,
			StatusCode: res.StatusCode,
			Message:    string(raw),
		}
	}
	return res, nil
}

func (c *Client) EnsureBucket(ctx context.Context) error {
	return c.ensureBucketNamed(ctx, c.bucket)
}

func (c *Client) ensureBucketNamed(ctx context.Context, bucket string) error {
	bucket = strings.TrimSpace(bucket)
	if bucket == "" {
		return fmt.Errorf("s3: bucket is required")
	}
	res, err := c.sendToBucket(ctx, bucket, http.MethodHead, "", nil, nil, 0, emptySHA256, nil)
	if err == nil {
		_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1024))
		_ = res.Body.Close()
		return nil
	}
	if statusCode(err) != http.StatusNotFound {
		return fmt.Errorf("s3 head bucket: %w", err)
	}
	if err := c.putBucket(ctx, bucket); err != nil && !errors.Is(err, pstorage.ErrAlreadyExists) {
		return err
	}
	return nil
}

func (c *Client) CreateBucket(ctx context.Context, bucket string) error {
	bucket = strings.TrimSpace(bucket)
	if bucket == "" {
		return fmt.Errorf("s3: bucket is required")
	}
	res, err := c.sendToBucket(ctx, bucket, http.MethodHead, "", nil, nil, 0, emptySHA256, nil)
	if err == nil {
		_ = res.Body.Close()
		return fmt.Errorf("%w: bucket %q", pstorage.ErrAlreadyExists, bucket)
	}
	if statusCode(err) != http.StatusNotFound {
		return fmt.Errorf("s3 head bucket: %w", err)
	}
	if err := c.putBucket(ctx, bucket); err != nil {
		return err
	}
	return nil
}

func (c *Client) putBucket(ctx context.Context, bucket string) error {
	res, err := c.sendToBucket(ctx, bucket, http.MethodPut, "", nil, nil, 0, emptySHA256, nil)
	if err != nil {
		if statusCode(err) == http.StatusConflict {
			return fmt.Errorf("%w: bucket %q", pstorage.ErrAlreadyExists, bucket)
		}
		return fmt.Errorf("s3 create bucket: %w", err)
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1024))
	_ = res.Body.Close()
	return nil
}

func (c *Client) DeleteBucket(ctx context.Context, bucket string) error {
	bucket = strings.TrimSpace(bucket)
	if bucket == "" {
		return fmt.Errorf("s3: bucket is required")
	}
	res, err := c.sendToBucket(ctx, bucket, http.MethodDelete, "", nil, nil, 0, emptySHA256, nil)
	if err != nil {
		if statusCode(err) == http.StatusNotFound {
			return pstorage.ErrNotFound
		}
		return fmt.Errorf("s3 delete bucket: %w", err)
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1024))
	_ = res.Body.Close()
	return nil
}

func (c *Client) ListBuckets(ctx context.Context) ([]string, error) {
	res, err := c.sendToBucket(ctx, "", http.MethodGet, "", nil, nil, 0, emptySHA256, nil)
	if err != nil {
		return nil, fmt.Errorf("s3 list buckets: %w", err)
	}
	defer res.Body.Close()
	var payload struct {
		Buckets struct {
			Bucket []struct {
				Name string `xml:"Name"`
			} `xml:"Bucket"`
		} `xml:"Buckets"`
	}
	if err := xml.NewDecoder(res.Body).Decode(&payload); err != nil {
		return nil, fmt.Errorf("s3 list buckets: decode response: %w", err)
	}
	names := make([]string, 0, len(payload.Buckets.Bucket))
	for _, item := range payload.Buckets.Bucket {
		if name := strings.TrimSpace(item.Name); name != "" {
			names = append(names, name)
		}
	}
	return names, nil
}

func (c *Client) Healthy(ctx context.Context) error {
	res, err := c.send(ctx, http.MethodHead, "", nil, nil, 0, emptySHA256, nil)
	if err != nil {
		if statusCode(err) == http.StatusNotFound {
			return fmt.Errorf("%w: bucket %q does not exist", pstorage.ErrNotFound, c.bucket)
		}
		return err
	}
	_ = res.Body.Close()
	return nil
}

func (c *Client) Put(ctx context.Context, key string, body io.Reader, contentType string, maxBytes int64) (pstorage.Object, error) {
	if body == nil {
		body = strings.NewReader("")
	}
	if maxBytes <= 0 {
		maxBytes = pstorage.DefaultMaxUploadBytes
	}
	tmp, size, hash, err := spoolBody(body, maxBytes)
	if err != nil {
		return pstorage.Object{}, err
	}
	defer func() {
		_ = tmp.Close()
		_ = os.Remove(tmp.Name())
	}()
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	res, err := c.send(ctx, http.MethodPut, key, nil, tmp, size, hash, map[string]string{
		"content-type": contentType,
	})
	if err != nil {
		return pstorage.Object{}, err
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 4096))
	etag := strings.TrimSpace(res.Header.Get("ETag"))
	return pstorage.Object{
		Key:          key,
		Size:         size,
		ContentType:  contentType,
		ETag:         etag,
		LastModified: c.now().UTC(),
	}, nil
}

func spoolBody(body io.Reader, maxBytes int64) (*os.File, int64, string, error) {
	tmp, err := os.CreateTemp("", "kaizen-s3-upload-*")
	if err != nil {
		return nil, 0, "", err
	}
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmp.Name())
	}
	h := sha256.New()
	n, copyErr := io.Copy(io.MultiWriter(tmp, h), io.LimitReader(body, maxBytes+1))
	if copyErr != nil {
		cleanup()
		return nil, 0, "", copyErr
	}
	if n > maxBytes {
		cleanup()
		return nil, 0, "", fmt.Errorf("%w: max %d bytes", pstorage.ErrTooLarge, maxBytes)
	}
	if _, err := tmp.Seek(0, io.SeekStart); err != nil {
		cleanup()
		return nil, 0, "", err
	}
	return tmp, n, hex.EncodeToString(h.Sum(nil)), nil
}

func objectFromResponse(key string, res *http.Response) pstorage.Object {
	contentType := res.Header.Get("Content-Type")
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	size := res.ContentLength
	if size < 0 {
		if raw := strings.TrimSpace(res.Header.Get("Content-Length")); raw != "" {
			if n, err := strconv.ParseInt(raw, 10, 64); err == nil {
				size = n
			}
		}
	}
	var lastModified time.Time
	if raw := strings.TrimSpace(res.Header.Get("Last-Modified")); raw != "" {
		if t, err := http.ParseTime(raw); err == nil {
			lastModified = t.UTC()
		}
	}
	return pstorage.Object{
		Key:          key,
		Size:         size,
		ContentType:  contentType,
		ETag:         strings.TrimSpace(res.Header.Get("ETag")),
		LastModified: lastModified,
	}
}

func (c *Client) Get(ctx context.Context, key string) (io.ReadCloser, pstorage.Object, error) {
	res, err := c.send(ctx, http.MethodGet, key, nil, nil, 0, emptySHA256, nil)
	if err != nil {
		if statusCode(err) == http.StatusNotFound {
			return nil, pstorage.Object{}, pstorage.ErrNotFound
		}
		return nil, pstorage.Object{}, err
	}
	return res.Body, objectFromResponse(key, res), nil
}

func (c *Client) Head(ctx context.Context, key string) (pstorage.Object, error) {
	res, err := c.send(ctx, http.MethodHead, key, nil, nil, 0, emptySHA256, nil)
	if err != nil {
		if statusCode(err) == http.StatusNotFound {
			return pstorage.Object{}, pstorage.ErrNotFound
		}
		return pstorage.Object{}, err
	}
	_ = res.Body.Close()
	return objectFromResponse(key, res), nil
}

func (c *Client) Delete(ctx context.Context, key string) error {
	res, err := c.send(ctx, http.MethodDelete, key, nil, nil, 0, emptySHA256, nil)
	if err != nil {
		if statusCode(err) == http.StatusNotFound {
			return nil
		}
		return err
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 1024))
	_ = res.Body.Close()
	return nil
}

func (c *Client) PresignGet(ctx context.Context, key string, ttl time.Duration) (string, time.Time, error) {
	if err := ctx.Err(); err != nil {
		return "", time.Time{}, err
	}
	if ttl <= 0 {
		ttl = pstorage.DefaultPresignTTL
	}
	if ttl > pstorage.MaxPresignTTL {
		ttl = pstorage.MaxPresignTTL
	}
	now := c.now().UTC()
	amzDate := now.Format("20060102T150405Z")
	date := now.Format("20060102")
	scope := credentialScope(date, c.region, serviceName)
	canonicalURI := c.canonicalPath(key)

	q := url.Values{}
	q.Set("X-Amz-Algorithm", signAlgorithm)
	q.Set("X-Amz-Credential", c.accessKey+"/"+scope)
	q.Set("X-Amz-Date", amzDate)
	q.Set("X-Amz-Expires", strconv.FormatInt(int64(ttl/time.Second), 10))
	q.Set("X-Amz-SignedHeaders", "host")

	headers := map[string]string{"host": c.host}
	creq := canonicalRequest(http.MethodGet, canonicalURI, canonicalQuery(q), headers, "UNSIGNED-PAYLOAD")
	sts := stringToSign(amzDate, scope, creq)
	sig := signature(c.secretKey, date, c.region, serviceName, sts)
	q.Set("X-Amz-Signature", sig)

	rawURL := c.origin + canonicalURI + "?" + canonicalQuery(q)
	return rawURL, now.Add(ttl), nil
}
