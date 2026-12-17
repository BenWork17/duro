package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
	"time"
)

const (
	SessionCookieName    = "duro_session"
	OAuthStateCookieName = "duro_oauth_state"
	SessionTokenPref     = "duro_st_"
	OAuthTicketPref      = "duro_ot_"
	DefaultSessionTTL    = 30 * 24 * time.Hour
)

// GenerateSessionToken creates a 256-bit CSPRNG opaque bearer/cookie token
// ("duro_st_<base64url(32B)>") and returns both the raw token and its SHA-256 hex digest.
// Only the SHA-256 digest is ever persisted in SQLite auth_sessions.
func GenerateSessionToken() (rawToken string, tokenSHA256 string, err error) {
	var buf [32]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", "", fmt.Errorf("auth.GenerateSessionToken rand: %w", err)
	}
	rawToken = SessionTokenPref + base64.RawURLEncoding.EncodeToString(buf[:])
	return rawToken, HashSessionToken(rawToken), nil
}

// GenerateRandomToken generates a URL-safe CSPRNG token with a custom prefix.
func GenerateRandomToken(prefix string, byteLen int) (string, error) {
	if byteLen <= 0 {
		byteLen = 32
	}
	buf := make([]byte, byteLen)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("auth.GenerateRandomToken rand: %w", err)
	}
	return prefix + base64.RawURLEncoding.EncodeToString(buf), nil
}

// HashSessionToken returns the lowercase SHA-256 hex digest of a raw session token.
func HashSessionToken(rawToken string) string {
	trimmed := strings.TrimSpace(rawToken)
	if trimmed == "" {
		return ""
	}
	sum := sha256.Sum256([]byte(trimmed))
	return hex.EncodeToString(sum[:])
}

// ExtractSessionToken extracts the raw session token from the HTTP request,
// prioritizing "Authorization: Bearer <token>" (impervious to third-party cookie
// restrictions when calling cross-origin from GitHub Pages) before falling back
// to the HttpOnly "duro_session" cookie.
func ExtractSessionToken(r *http.Request) string {
	if r == nil {
		return ""
	}
	authz := strings.TrimSpace(r.Header.Get("Authorization"))
	if len(authz) > 7 && strings.EqualFold(authz[:7], "Bearer ") {
		if tok := strings.TrimSpace(authz[7:]); tok != "" {
			return tok
		}
	}
	if c, err := r.Cookie(SessionCookieName); err == nil {
		if tok := strings.TrimSpace(c.Value); tok != "" {
			return tok
		}
	}
	return ""
}

// SetSessionCookie writes the HttpOnly duro_session cookie with SameSite=Lax
// and automatic Secure flag detection on production/HTTPS requests.
func SetSessionCookie(w http.ResponseWriter, r *http.Request, rawToken string, expiresAt time.Time, forceSecure bool) {
	maxAge := int(time.Until(expiresAt).Seconds())
	if maxAge < 1 {
		maxAge = int(DefaultSessionTTL.Seconds())
	}
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    rawToken,
		Path:     "/",
		Expires:  expiresAt.UTC(),
		MaxAge:   maxAge,
		HttpOnly: true,
		Secure:   forceSecure || IsHTTPSRequest(r),
		SameSite: http.SameSiteLaxMode,
	})
}

// ClearSessionCookie expires the HttpOnly duro_session cookie on logout or session invalidation.
func ClearSessionCookie(w http.ResponseWriter, r *http.Request, forceSecure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     SessionCookieName,
		Value:    "",
		Path:     "/",
		Expires:  time.Unix(0, 0).UTC(),
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   forceSecure || IsHTTPSRequest(r),
		SameSite: http.SameSiteLaxMode,
	})
}

// SetOAuthStateCookie binds the Google OAuth PKCE state to the originating browser via SHA-256(stateID).
func SetOAuthStateCookie(w http.ResponseWriter, r *http.Request, stateID string, forceSecure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     OAuthStateCookieName,
		Value:    HashSessionToken(stateID),
		Path:     "/api/v1/auth/google",
		MaxAge:   600,
		HttpOnly: true,
		Secure:   forceSecure || IsHTTPSRequest(r),
		SameSite: http.SameSiteLaxMode,
	})
}

// ClearOAuthStateCookie expires the temporary OAuth state binding cookie after callback handling.
func ClearOAuthStateCookie(w http.ResponseWriter, r *http.Request, forceSecure bool) {
	http.SetCookie(w, &http.Cookie{
		Name:     OAuthStateCookieName,
		Value:    "",
		Path:     "/api/v1/auth/google",
		Expires:  time.Unix(0, 0).UTC(),
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   forceSecure || IsHTTPSRequest(r),
		SameSite: http.SameSiteLaxMode,
	})
}

// IsHTTPSRequest reports whether the HTTP request arrived over TLS directly or via an HTTPS reverse proxy.
func IsHTTPSRequest(r *http.Request) bool {
	if r == nil {
		return false
	}
	if r.TLS != nil {
		return true
	}
	proto := strings.ToLower(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")))
	return proto == "https"
}

func isHTTPSRequest(r *http.Request) bool {
	return IsHTTPSRequest(r)
}
