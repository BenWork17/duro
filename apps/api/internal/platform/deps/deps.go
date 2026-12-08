// Package deps pins all Wave 2 Go 1.24 backend dependencies via blank imports
// so `go mod tidy` preserves go.mod and go.sum without Wave 2 workers needing
// to modify module manifests concurrently.
package deps

import (
	_ "github.com/andybalholm/brotli"
	_ "github.com/go-chi/chi/v5"
	_ "github.com/go-chi/chi/v5/middleware"
	_ "github.com/go-chi/cors"
	_ "github.com/go-chi/httprate"
	_ "github.com/ikawaha/kagome-dict/ipa"
	_ "github.com/ikawaha/kagome/v2/tokenizer"
	_ "golang.org/x/crypto/argon2"
	_ "google.golang.org/genai"
	_ "modernc.org/sqlite"
)
