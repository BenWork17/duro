package auth

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/argon2"
)

const (
	MinPasswordLength = 8
	MaxPasswordLength = 128

	argonTime    uint32 = 2
	argonMemory  uint32 = 65536 // 64 MiB
	argonThreads uint8  = 4
	argonKeyLen  uint32 = 32
	argonSaltLen        = 16

	defaultPBKDF2Iter   = 210000
	defaultPBKDF2KeyLen = 32
)

var (
	ErrPasswordTooShort = errors.New("password must be at least 8 characters")
	ErrPasswordTooLong  = errors.New("password exceeds maximum allowed length")
	ErrInvalidPHCHash   = errors.New("unsupported or malformed PHC password hash")

	dummyArgon2Hash string
)

func init() {
	// Precompute a valid Argon2id PHC hash once at process boot so VerifyDummyPassword
	// equalizes login response timing when an email does not exist or is OAuth-only.
	salt := []byte("duro-dummy-salt!")
	key := argon2.IDKey([]byte("DuroDummyTimingGuard!2026"), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	dummyArgon2Hash = fmt.Sprintf(
		"$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version,
		argonMemory,
		argonTime,
		argonThreads,
		base64.RawStdEncoding.EncodeToString(salt),
		base64.RawStdEncoding.EncodeToString(key),
	)
}

// ValidatePasswordLength checks character count bounds [8..128].
func ValidatePasswordLength(pw string) error {
	n := utf8.RuneCountInString(pw)
	if n < MinPasswordLength {
		return ErrPasswordTooShort
	}
	if n > MaxPasswordLength || len(pw) > MaxPasswordLength*4 {
		return ErrPasswordTooLong
	}
	return nil
}

// HashPasswordArgon2id hashes a password using Argon2id (m=65536, t=2, p=4, 16B CSPRNG salt, 32B key)
// encoded in canonical PHC format: $argon2id$v=19$m=65536,t=2,p=4$<b64Salt>$<b64Hash>.
func HashPasswordArgon2id(password string) (string, error) {
	if err := ValidatePasswordLength(password); err != nil {
		return "", err
	}
	var salt [argonSaltLen]byte
	if _, err := rand.Read(salt[:]); err != nil {
		return "", fmt.Errorf("auth.HashPasswordArgon2id salt: %w", err)
	}
	key := argon2.IDKey([]byte(password), salt[:], argonTime, argonMemory, argonThreads, argonKeyLen)
	encoded := fmt.Sprintf(
		"$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version,
		argonMemory,
		argonTime,
		argonThreads,
		base64.RawStdEncoding.EncodeToString(salt[:]),
		base64.RawStdEncoding.EncodeToString(key),
	)
	return encoded, nil
}

// HashPasswordPBKDF2 hashes a password using Go 1.24 stdlib crypto/pbkdf2 (PBKDF2-HMAC-SHA256)
// in PHC format: $pbkdf2-sha256$i=210000$<b64Salt>$<b64Hash>.
func HashPasswordPBKDF2(password string, iterations int) (string, error) {
	if err := ValidatePasswordLength(password); err != nil {
		return "", err
	}
	if iterations <= 0 {
		iterations = defaultPBKDF2Iter
	}
	var salt [argonSaltLen]byte
	if _, err := rand.Read(salt[:]); err != nil {
		return "", fmt.Errorf("auth.HashPasswordPBKDF2 salt: %w", err)
	}
	key, err := pbkdf2.Key(sha256.New, password, salt[:], iterations, defaultPBKDF2KeyLen)
	if err != nil {
		return "", fmt.Errorf("auth.HashPasswordPBKDF2 derive: %w", err)
	}
	return fmt.Sprintf(
		"$pbkdf2-sha256$i=%d$%s$%s",
		iterations,
		base64.RawStdEncoding.EncodeToString(salt[:]),
		base64.RawStdEncoding.EncodeToString(key),
	), nil
}

// VerifyPassword verifies a candidate password against an Argon2id or PBKDF2-SHA256 PHC string
// in constant time.
func VerifyPassword(password, encodedHash string) (bool, error) {
	if encodedHash == "" {
		return false, ErrInvalidPHCHash
	}
	if len(password) > MaxPasswordLength*4 {
		// Prevent CPU amplification on giant inputs while still running dummy work on bounded slice.
		password = password[:MaxPasswordLength*4]
	}

	switch {
	case strings.HasPrefix(encodedHash, "$argon2id$"):
		return verifyArgon2idPHC(password, encodedHash)
	case strings.HasPrefix(encodedHash, "$pbkdf2-sha256$"):
		return verifyPBKDF2PHC(password, encodedHash)
	default:
		return false, ErrInvalidPHCHash
	}
}

// VerifyDummyPassword performs a full Argon2id derivation against a precomputed dummy hash
// to eliminate timing side-channels when an email does not exist or has no password set.
func VerifyDummyPassword(password string) {
	_, _ = VerifyPassword(password, dummyArgon2Hash)
}

func verifyArgon2idPHC(password, phc string) (bool, error) {
	// Expected: $argon2id$v=19$m=65536,t=2,p=4$<salt>$<hash>
	parts := strings.Split(phc, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false, ErrInvalidPHCHash
	}

	var version int
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil || version != argon2.Version {
		return false, ErrInvalidPHCHash
	}

	var (
		memory  uint32
		timeItr uint32
		threads uint8
	)
	for _, kv := range strings.Split(parts[3], ",") {
		switch {
		case strings.HasPrefix(kv, "m="):
			v, err := strconv.ParseUint(strings.TrimPrefix(kv, "m="), 10, 32)
			if err != nil {
				return false, ErrInvalidPHCHash
			}
			memory = uint32(v)
		case strings.HasPrefix(kv, "t="):
			v, err := strconv.ParseUint(strings.TrimPrefix(kv, "t="), 10, 32)
			if err != nil {
				return false, ErrInvalidPHCHash
			}
			timeItr = uint32(v)
		case strings.HasPrefix(kv, "p="):
			v, err := strconv.ParseUint(strings.TrimPrefix(kv, "p="), 10, 8)
			if err != nil {
				return false, ErrInvalidPHCHash
			}
			threads = uint8(v)
		}
	}
	if memory == 0 || timeItr == 0 || threads == 0 {
		return false, ErrInvalidPHCHash
	}

	salt, err := decodeFlexibleBase64(parts[4])
	if err != nil || len(salt) == 0 {
		return false, ErrInvalidPHCHash
	}
	expectedHash, err := decodeFlexibleBase64(parts[5])
	if err != nil || len(expectedHash) == 0 {
		return false, ErrInvalidPHCHash
	}

	derived := argon2.IDKey([]byte(password), salt, timeItr, memory, threads, uint32(len(expectedHash)))
	return subtle.ConstantTimeCompare(derived, expectedHash) == 1, nil
}

func verifyPBKDF2PHC(password, phc string) (bool, error) {
	// Expected: $pbkdf2-sha256$i=210000$<salt>$<hash>
	parts := strings.Split(phc, "$")
	if len(parts) != 5 || parts[1] != "pbkdf2-sha256" {
		return false, ErrInvalidPHCHash
	}
	if !strings.HasPrefix(parts[2], "i=") {
		return false, ErrInvalidPHCHash
	}
	iter, err := strconv.Atoi(strings.TrimPrefix(parts[2], "i="))
	if err != nil || iter < 1000 || iter > 5_000_000 {
		return false, ErrInvalidPHCHash
	}
	salt, err := decodeFlexibleBase64(parts[3])
	if err != nil || len(salt) == 0 {
		return false, ErrInvalidPHCHash
	}
	expectedHash, err := decodeFlexibleBase64(parts[4])
	if err != nil || len(expectedHash) == 0 {
		return false, ErrInvalidPHCHash
	}
	derived, err := pbkdf2.Key(sha256.New, password, salt, iter, len(expectedHash))
	if err != nil {
		return false, err
	}
	return subtle.ConstantTimeCompare(derived, expectedHash) == 1, nil
}

func decodeFlexibleBase64(s string) ([]byte, error) {
	if b, err := base64.RawStdEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	if b, err := base64.RawURLEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	if b, err := base64.StdEncoding.DecodeString(s); err == nil {
		return b, nil
	}
	return base64.URLEncoding.DecodeString(s)
}
