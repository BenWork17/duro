package auth

import (
	"math"
	"strings"
	"sync"
	"time"
)

const (
	DefaultBruteForceMaxFailures = 5
	DefaultBruteForceWindow      = 10 * time.Minute
	DefaultBruteForceLockout     = 5 * time.Minute
)

type failureBucket struct {
	failures    []time.Time
	lockedUntil time.Time
}

// BruteForceGuard enforces temporary 5-minute lockouts after 5 consecutive wrong
// password attempts within 10 minutes keyed by (normalizedEmail, clientIP).
type BruteForceGuard struct {
	mu          sync.Mutex
	maxFailures int
	window      time.Duration
	lockout     time.Duration
	buckets     map[string]*failureBucket
	opsCount    uint64
}

// NewBruteForceGuard constructs a thread-safe brute-force login protector.
func NewBruteForceGuard(maxFailures int, window, lockout time.Duration) *BruteForceGuard {
	if maxFailures <= 0 {
		maxFailures = DefaultBruteForceMaxFailures
	}
	if window <= 0 {
		window = DefaultBruteForceWindow
	}
	if lockout <= 0 {
		lockout = DefaultBruteForceLockout
	}
	return &BruteForceGuard{
		maxFailures: maxFailures,
		window:      window,
		lockout:     lockout,
		buckets:     make(map[string]*failureBucket),
	}
}

func bruteForceKey(email, clientIP string) string {
	normEmail := NormalizeEmail(email)
	normIP := strings.TrimSpace(clientIP)
	if normIP == "" {
		normIP = "local"
	}
	return normEmail + "|" + normIP
}

// Check reports whether (email, clientIP) is currently locked out and the remaining seconds.
func (g *BruteForceGuard) Check(email, clientIP string, now time.Time) (locked bool, retryAfterSec int) {
	if g == nil {
		return false, 0
	}
	key := bruteForceKey(email, clientIP)

	g.mu.Lock()
	defer g.mu.Unlock()

	b, ok := g.buckets[key]
	if !ok {
		return false, 0
	}
	if !b.lockedUntil.IsZero() {
		if now.Before(b.lockedUntil) {
			rem := int(math.Ceil(b.lockedUntil.Sub(now).Seconds()))
			if rem < 1 {
				rem = 1
			}
			return true, rem
		}
		// Lockout expired — clear stale failure history.
		delete(g.buckets, key)
		return false, 0
	}
	return false, 0
}

// RecordFailure records a failed credential attempt for (email, clientIP) and triggers
// a lockout when consecutive failures within the sliding window reach maxFailures.
func (g *BruteForceGuard) RecordFailure(email, clientIP string, now time.Time) (lockedNow bool, retryAfterSec int) {
	if g == nil {
		return false, 0
	}
	key := bruteForceKey(email, clientIP)

	g.mu.Lock()
	defer g.mu.Unlock()

	g.opsCount++
	if g.opsCount%256 == 0 {
		g.evictExpiredLocked(now)
	}

	b, ok := g.buckets[key]
	if !ok {
		b = &failureBucket{}
		g.buckets[key] = b
	}

	if !b.lockedUntil.IsZero() && now.Before(b.lockedUntil) {
		rem := int(math.Ceil(b.lockedUntil.Sub(now).Seconds()))
		if rem < 1 {
			rem = 1
		}
		return true, rem
	}
	if !b.lockedUntil.IsZero() && !now.Before(b.lockedUntil) {
		b.lockedUntil = time.Time{}
		b.failures = nil
	}

	cutoff := now.Add(-g.window)
	kept := b.failures[:0]
	for _, ts := range b.failures {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	b.failures = append(kept, now)

	if len(b.failures) >= g.maxFailures {
		b.lockedUntil = now.Add(g.lockout)
		b.failures = nil
		return true, int(math.Ceil(g.lockout.Seconds()))
	}
	return false, 0
}

// Reset clears any accumulated failure count for (email, clientIP) upon successful authentication.
func (g *BruteForceGuard) Reset(email, clientIP string) {
	if g == nil {
		return
	}
	key := bruteForceKey(email, clientIP)
	g.mu.Lock()
	delete(g.buckets, key)
	g.mu.Unlock()
}

func (g *BruteForceGuard) evictExpiredLocked(now time.Time) {
	cutoff := now.Add(-g.window)
	for k, b := range g.buckets {
		if !b.lockedUntil.IsZero() {
			if !now.Before(b.lockedUntil) {
				delete(g.buckets, k)
			}
			continue
		}
		alive := false
		for _, ts := range b.failures {
			if ts.After(cutoff) {
				alive = true
				break
			}
		}
		if !alive {
			delete(g.buckets, k)
		}
	}
}
