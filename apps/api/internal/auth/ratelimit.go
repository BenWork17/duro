package auth

import (
	"math"
	"strings"
	"sync"
	"time"
)

const (
	DefaultBruteForceMaxFailures    = 5
	DefaultBruteForceWindow         = 10 * time.Minute
	DefaultBruteForceLockout        = 5 * time.Minute
	DefaultAccountMaxFailures       = 20
	DefaultAccountWindow            = 15 * time.Minute
	DefaultAccountLockout           = 15 * time.Minute
	DefaultBruteForceMaxBuckets     = 20000
)

type failureBucket struct {
	failures    []time.Time
	lockedUntil time.Time
	window      time.Duration
}

// BruteForceGuard enforces temporary lockouts keyed both by (normalizedEmail, clientIP)
// and per-account (normalizedEmail) to prevent distributed credential stuffing while bounding memory.
type BruteForceGuard struct {
	mu                 sync.Mutex
	maxFailures        int
	window             time.Duration
	lockout            time.Duration
	accountMaxFailures int
	accountWindow      time.Duration
	accountLockout     time.Duration
	maxBuckets         int
	buckets            map[string]*failureBucket
	opsCount           uint64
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
	acctMax := max(DefaultAccountMaxFailures, maxFailures*4)
	return &BruteForceGuard{
		maxFailures:        maxFailures,
		window:             window,
		lockout:            lockout,
		accountMaxFailures: acctMax,
		accountWindow:      DefaultAccountWindow,
		accountLockout:     DefaultAccountLockout,
		maxBuckets:         DefaultBruteForceMaxBuckets,
		buckets:            make(map[string]*failureBucket),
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

func accountKey(email string) string {
	normEmail := NormalizeEmail(email)
	if normEmail == "" {
		return ""
	}
	return "acct:" + normEmail
}

// Check reports whether (email, clientIP) or the account (email) is currently locked out.
func (g *BruteForceGuard) Check(email, clientIP string, now time.Time) (locked bool, retryAfterSec int) {
	if g == nil {
		return false, 0
	}
	pairKey := bruteForceKey(email, clientIP)
	acctKey := accountKey(email)

	g.mu.Lock()
	defer g.mu.Unlock()

	if l, rem := g.checkBucketLocked(pairKey, now); l {
		return true, rem
	}
	if acctKey != "" {
		if l, rem := g.checkBucketLocked(acctKey, now); l {
			return true, rem
		}
	}
	return false, 0
}

func (g *BruteForceGuard) checkBucketLocked(key string, now time.Time) (bool, int) {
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
		delete(g.buckets, key)
		return false, 0
	}
	return false, 0
}

// RecordFailure records a failed credential attempt for both (email, clientIP) and per-account (email).
func (g *BruteForceGuard) RecordFailure(email, clientIP string, now time.Time) (lockedNow bool, retryAfterSec int) {
	if g == nil {
		return false, 0
	}
	pairKey := bruteForceKey(email, clientIP)
	acctKey := accountKey(email)

	g.mu.Lock()
	defer g.mu.Unlock()

	g.opsCount++
	if g.opsCount%256 == 0 || len(g.buckets) >= g.maxBuckets {
		g.evictExpiredLocked(now)
	}

	pairLocked, pairRem := g.recordBucketLocked(pairKey, g.maxFailures, g.window, g.lockout, now)
	acctLocked, acctRem := false, 0
	if acctKey != "" {
		acctLocked, acctRem = g.recordBucketLocked(acctKey, g.accountMaxFailures, g.accountWindow, g.accountLockout, now)
	}
	if acctLocked && (!pairLocked || acctRem > pairRem) {
		return true, acctRem
	}
	return pairLocked, pairRem
}

func (g *BruteForceGuard) recordBucketLocked(key string, maxFail int, win, lockDur time.Duration, now time.Time) (bool, int) {
	b, ok := g.buckets[key]
	if !ok {
		g.ensureCapacityLocked(now)
		b = &failureBucket{window: win}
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

	cutoff := now.Add(-win)
	kept := b.failures[:0]
	for _, ts := range b.failures {
		if ts.After(cutoff) {
			kept = append(kept, ts)
		}
	}
	b.failures = append(kept, now)

	if len(b.failures) >= maxFail {
		b.lockedUntil = now.Add(lockDur)
		b.failures = nil
		return true, int(math.Ceil(lockDur.Seconds()))
	}
	return false, 0
}

// Reset clears accumulated failures for (email, clientIP) and per-account upon successful authentication.
func (g *BruteForceGuard) Reset(email, clientIP string) {
	if g == nil {
		return
	}
	pairKey := bruteForceKey(email, clientIP)
	acctKey := accountKey(email)
	g.mu.Lock()
	delete(g.buckets, pairKey)
	if acctKey != "" {
		delete(g.buckets, acctKey)
	}
	g.mu.Unlock()
}

func (g *BruteForceGuard) ensureCapacityLocked(now time.Time) {
	if len(g.buckets) < g.maxBuckets {
		return
	}
	g.evictExpiredLocked(now)
	if len(g.buckets) < g.maxBuckets {
		return
	}
	// Evict unlocked entries first, then any entry to strictly preserve the maxBuckets memory ceiling.
	for k, b := range g.buckets {
		if b.lockedUntil.IsZero() {
			delete(g.buckets, k)
			if len(g.buckets) < g.maxBuckets {
				return
			}
		}
	}
	for k := range g.buckets {
		delete(g.buckets, k)
		if len(g.buckets) < g.maxBuckets {
			return
		}
	}
}

func (g *BruteForceGuard) evictExpiredLocked(now time.Time) {
	for k, b := range g.buckets {
		if !b.lockedUntil.IsZero() {
			if !now.Before(b.lockedUntil) {
				delete(g.buckets, k)
			}
			continue
		}
		win := b.window
		if win <= 0 {
			win = g.window
		}
		cutoff := now.Add(-win)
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
