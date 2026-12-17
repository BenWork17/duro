package auth

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

const (
	defaultGoogleAuthEndpoint     = "https://accounts.google.com/o/oauth2/v2/auth"
	defaultGoogleTokenEndpoint    = "https://oauth2.googleapis.com/token"
	defaultGoogleUserInfoEndpoint = "https://openidconnect.googleapis.com/v1/userinfo"
)

// GoogleOAuthConfig configures pure-stdlib Google OAuth 2.0 PKCE (S256) + OIDC userinfo exchange.
type GoogleOAuthConfig struct {
	ClientID          string
	ClientSecret      string
	RedirectURI       string
	FrontendBaseURL   string // e.g. "http://localhost:5173" or "https://benwork17.github.io/duro"
	AllowedOrigins    []string
	AllowLocalOrigins bool // Only true when DURO_ENV != "production"
	AuthEndpoint      string
	TokenEndpoint     string
	UserInfoEndpoint  string
	HTTPClient        *http.Client
}

// GoogleOAuthConfigFromEnv reads Google OAuth configuration from process environment variables.
func GoogleOAuthConfigFromEnv(allowedOrigins []string) GoogleOAuthConfig {
	frontendBase := strings.TrimSpace(os.Getenv("DURO_WEB_BASE_URL"))
	if frontendBase == "" {
		frontendBase = strings.TrimSpace(os.Getenv("PUBLIC_WEB_ORIGIN"))
	}
	isProd := strings.EqualFold(strings.TrimSpace(os.Getenv("DURO_ENV")), "production")
	return GoogleOAuthConfig{
		ClientID:          strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_ID")),
		ClientSecret:      strings.TrimSpace(os.Getenv("GOOGLE_CLIENT_SECRET")),
		RedirectURI:       strings.TrimSpace(os.Getenv("GOOGLE_REDIRECT_URI")),
		FrontendBaseURL:   strings.TrimRight(frontendBase, "/"),
		AllowedOrigins:    allowedOrigins,
		AllowLocalOrigins: !isProd,
		AuthEndpoint:      defaultGoogleAuthEndpoint,
		TokenEndpoint:     defaultGoogleTokenEndpoint,
		UserInfoEndpoint:  defaultGoogleUserInfoEndpoint,
		HTTPClient:        &http.Client{Timeout: 10 * time.Second},
	}
}

// Configured reports whether both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set.
func (c GoogleOAuthConfig) Configured() bool {
	return strings.TrimSpace(c.ClientID) != "" && strings.TrimSpace(c.ClientSecret) != ""
}

// Status builds the public GoogleOAuthStatusResponse for /auth/config, /auth/session, and /auth/google/status.
func (c GoogleOAuthConfig) Status() contracts.GoogleOAuthStatusResponse {
	if c.Configured() {
		return contracts.GoogleOAuthStatusResponse{
			Enabled:    true,
			Configured: true,
			Provider:   "google",
		}
	}
	return contracts.GoogleOAuthStatusResponse{
		Enabled:    false,
		Configured: false,
		Provider:   "google",
		ReasonVi:   "Máy chủ chưa thiết lập GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET. Vui lòng đăng nhập bằng Email và Mật khẩu.",
	}
}

func computePKCES256Challenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

type googleTokenResponse struct {
	AccessToken string `json:"access_token"`
	TokenType   string `json:"token_type"`
	ExpiresIn   int    `json:"expires_in"`
	IDToken     string `json:"id_token"`
}

type googleUserInfo struct {
	Sub           string `json:"sub"`
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
}

func (c GoogleOAuthConfig) resolveCallbackURI(r *http.Request) string {
	if strings.TrimSpace(c.RedirectURI) != "" {
		return strings.TrimSpace(c.RedirectURI)
	}
	scheme := "http"
	if isHTTPSRequest(r) {
		scheme = "https"
	}
	host := r.Host
	if host == "" {
		host = "localhost:8080"
	}
	return scheme + "://" + host + "/api/v1/auth/google/callback"
}

func containsForbiddenRedirectChars(s string) bool {
	for _, r := range s {
		if r == '\\' || r == '\r' || r == '\n' || r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}

// sanitizeReturnTarget ensures OAuth redirects only return to relative SPA paths or configured allowed origins.
func (c GoogleOAuthConfig) sanitizeReturnTarget(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || containsForbiddenRedirectChars(trimmed) {
		return "/"
	}
	if strings.HasPrefix(trimmed, "/") && !strings.HasPrefix(trimmed, "//") {
		return trimmed
	}
	u, err := url.Parse(trimmed)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "/"
	}
	origin := strings.ToLower(u.Scheme + "://" + u.Host)
	for _, ao := range c.AllowedOrigins {
		if parsed, err := url.Parse(strings.TrimSpace(ao)); err == nil && parsed.Scheme != "" && parsed.Host != "" {
			if strings.ToLower(parsed.Scheme+"://"+parsed.Host) == origin {
				return trimmed
			}
		}
	}
	if c.FrontendBaseURL != "" {
		if parsed, err := url.Parse(c.FrontendBaseURL); err == nil && parsed.Scheme != "" && parsed.Host != "" {
			if strings.ToLower(parsed.Scheme+"://"+parsed.Host) == origin {
				return trimmed
			}
		}
	}
	return "/"
}

func (c GoogleOAuthConfig) buildSPACallbackRedirect(returnTo string, params url.Values) string {
	base := strings.TrimRight(c.FrontendBaseURL, "/")
	if base == "" {
		if strings.HasPrefix(returnTo, "http://") || strings.HasPrefix(returnTo, "https://") {
			if u, err := url.Parse(returnTo); err == nil {
				if u.Scheme == "https" || c.AllowLocalOrigins {
					base = u.Scheme + "://" + u.Host
					if strings.HasPrefix(u.Path, "/duro/") || u.Path == "/duro" {
						base += "/duro"
					}
				}
			}
		}
	}
	if base == "" {
		if c.AllowLocalOrigins {
			base = "http://localhost:5173"
		} else {
			// Production guard: NEVER fall back to cleartext http://localhost:5173!
			for _, ao := range c.AllowedOrigins {
				trimmed := strings.TrimRight(strings.TrimSpace(ao), "/")
				if strings.HasPrefix(strings.ToLower(trimmed), "https://") {
					base = trimmed
					break
				}
			}
		}
	}
	target := base + "/auth/google/callback"
	if len(params) > 0 {
		target += "?" + params.Encode()
	}
	return target
}

func (c GoogleOAuthConfig) exchangeCodeAndFetchProfile(
	ctx context.Context,
	code, codeVerifier, redirectURI string,
) (googleUserInfo, error) {
	httpClient := c.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}
	tokenURL := c.TokenEndpoint
	if tokenURL == "" {
		tokenURL = defaultGoogleTokenEndpoint
	}
	userInfoURL := c.UserInfoEndpoint
	if userInfoURL == "" {
		userInfoURL = defaultGoogleUserInfoEndpoint
	}

	form := url.Values{
		"client_id":     {c.ClientID},
		"client_secret": {c.ClientSecret},
		"code":          {code},
		"code_verifier": {codeVerifier},
		"grant_type":    {"authorization_code"},
		"redirect_uri":  {redirectURI},
	}

	tokReq, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return googleUserInfo{}, err
	}
	tokReq.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	tokReq.Header.Set("Accept", "application/json")

	tokResp, err := httpClient.Do(tokReq)
	if err != nil {
		return googleUserInfo{}, fmt.Errorf("google token exchange request: %w", err)
	}
	defer tokResp.Body.Close()

	tokBody, err := io.ReadAll(io.LimitReader(tokResp.Body, 64*1024))
	if err != nil {
		return googleUserInfo{}, err
	}
	if tokResp.StatusCode < 200 || tokResp.StatusCode >= 300 {
		return googleUserInfo{}, fmt.Errorf("google token exchange status %d", tokResp.StatusCode)
	}

	var tok googleTokenResponse
	if err := json.Unmarshal(tokBody, &tok); err != nil || strings.TrimSpace(tok.AccessToken) == "" {
		return googleUserInfo{}, fmt.Errorf("invalid google token response")
	}

	uiReq, err := http.NewRequestWithContext(ctx, http.MethodGet, userInfoURL, nil)
	if err != nil {
		return googleUserInfo{}, err
	}
	uiReq.Header.Set("Authorization", "Bearer "+tok.AccessToken)
	uiReq.Header.Set("Accept", "application/json")

	uiResp, err := httpClient.Do(uiReq)
	if err != nil {
		return googleUserInfo{}, fmt.Errorf("google userinfo request: %w", err)
	}
	defer uiResp.Body.Close()

	uiBody, err := io.ReadAll(io.LimitReader(uiResp.Body, 64*1024))
	if err != nil {
		return googleUserInfo{}, err
	}
	if uiResp.StatusCode < 200 || uiResp.StatusCode >= 300 {
		return googleUserInfo{}, fmt.Errorf("google userinfo status %d", uiResp.StatusCode)
	}

	var info googleUserInfo
	if err := json.Unmarshal(uiBody, &info); err != nil {
		return googleUserInfo{}, fmt.Errorf("decode google userinfo: %w", err)
	}
	if strings.TrimSpace(info.Sub) == "" || strings.TrimSpace(info.Email) == "" {
		return googleUserInfo{}, fmt.Errorf("incomplete google userinfo claims")
	}
	return info, nil
}
