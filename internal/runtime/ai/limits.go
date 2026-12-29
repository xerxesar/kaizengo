package ai

import (
	"math"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	defaultRateLimitPerMinute = 30
	defaultMaxConcurrentChats = 8
	defaultMaxRequestBodyMB   = 32
	defaultMaxRequestMessages = 200
	limiterIdlePruneAge       = 10 * time.Minute
	limiterPruneThreshold     = 1000
)

type chatLimits struct {
	rateLimitPerMinute int
	maxConcurrent      int
	maxRequestBodyMB   int
	maxRequestMessages int
}

func loadChatLimits() chatLimits {
	maxBodyMB := envLimit("KaizenGo_AI_MAX_BODY_MB", defaultMaxRequestBodyMB)
	if maxBodyMB == 0 {
		maxBodyMB = defaultMaxRequestBodyMB
	}

	return chatLimits{
		rateLimitPerMinute: envLimit("KaizenGo_AI_RATE_LIMIT_PER_MIN", defaultRateLimitPerMinute),
		maxConcurrent:      envLimit("KaizenGo_AI_MAX_CONCURRENCY", defaultMaxConcurrentChats),
		maxRequestBodyMB:   maxBodyMB,
		maxRequestMessages: envLimit("KaizenGo_AI_MAX_MESSAGES", defaultMaxRequestMessages),
	}
}

func envLimit(key string, fallback int) int {
	raw := strings.TrimSpace(os.Getenv(key))
	if raw == "" {
		return fallback
	}

	value, err := strconv.Atoi(raw)
	if err != nil || value < 0 {
		return fallback
	}
	return value
}

type chatLimiter struct {
	mu        sync.Mutex
	buckets   map[string]*chatBucket
	perMinute float64
	now       func() time.Time
}

type chatBucket struct {
	tokens     float64
	lastRefill time.Time
	lastSeen   time.Time
}

func newChatLimiter(perMinute int) *chatLimiter {
	if perMinute <= 0 {
		return nil
	}
	return &chatLimiter{
		buckets:   map[string]*chatBucket{},
		perMinute: float64(perMinute),
		now:       time.Now,
	}
}

// allow takes one token for userID from a per-user token bucket. When the
// bucket is empty it returns a retry delay.
func (l *chatLimiter) allow(userID string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	bucket, ok := l.buckets[userID]
	if !ok {
		bucket = &chatBucket{tokens: l.perMinute, lastRefill: now}
		l.buckets[userID] = bucket
	}

	if elapsed := now.Sub(bucket.lastRefill).Seconds(); elapsed > 0 {
		refill := elapsed * l.perMinute / 60
		bucket.tokens = math.Min(l.perMinute, bucket.tokens+refill)
		bucket.lastRefill = now
	}
	bucket.lastSeen = now

	if len(l.buckets) > limiterPruneThreshold {
		l.pruneLocked(now)
	}

	if bucket.tokens >= 1 {
		bucket.tokens--
		return true, 0
	}

	waitSeconds := math.Ceil((1 - bucket.tokens) * 60 / l.perMinute)
	return false, time.Duration(waitSeconds) * time.Second
}

func (l *chatLimiter) pruneLocked(now time.Time) {
	for id, bucket := range l.buckets {
		if now.Sub(bucket.lastSeen) > limiterIdlePruneAge {
			delete(l.buckets, id)
		}
	}
}

func makeChatSlots(limit int) chan struct{} {
	if limit <= 0 {
		return nil
	}
	return make(chan struct{}, limit)
}
