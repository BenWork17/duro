// Package kanji provides Chi v5 HTTP handlers for Kanji character lookup,
// 32-point KanjiVG vector retrieval, and Sino-Vietnamese phonetic family graphs.
package kanji

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/BenWork17/duro/apps/api/internal/dict"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

const (
	maxKanjiQueryRunes = 200
	maxKanjiRadicals   = 12
)

// Handler serves /api/v1/kanji HTTP routes over Chi v5.
type Handler struct {
	repo *dict.Repository
}

// NewHandler creates a new Kanji HTTP handler backed by dict.Repository.
func NewHandler(repo *dict.Repository) *Handler {
	return &Handler{repo: repo}
}

// Routes returns the Chi router mounted under /api/v1/kanji.
func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()

	r.Get("/phonetic-families", h.HandlePhoneticFamilies)
	r.Get("/phonetic-graph", h.HandlePhoneticFamilies)
	r.Get("/radicals", h.HandleRadicals)
	r.Get("/{char}", h.HandleGetKanji)
	r.Get("/{char}/vg", h.HandleGetKanjiVG)

	return r
}

func writeJSON(w http.ResponseWriter, status int, cacheControl string, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	if cacheControl != "" {
		w.Header().Set("Cache-Control", cacheControl)
	}
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeProblem(w http.ResponseWriter, r *http.Request, status int, code, title, detailVi string) {
	w.Header().Set("Content-Type", "application/problem+json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(contracts.ProblemDetail{
		Type:      "https://duro.vn/problems/" + strings.ToLower(strings.ReplaceAll(code, "_", "-")),
		Title:     title,
		Status:    status,
		Code:      code,
		DetailVi:  detailVi,
		RequestID: middleware.GetReqID(r.Context()),
	})
}

func decodeCharParam(r *http.Request) string {
	raw := chi.URLParam(r, "char")
	if unescaped, err := url.PathUnescape(raw); err == nil {
		return strings.TrimSpace(unescaped)
	}
	return strings.TrimSpace(raw)
}

func (h *Handler) HandlePhoneticFamilies(w http.ResponseWriter, r *http.Request) {
	items, err := h.repo.ListPhoneticFamilies(r.Context())
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "PHONETIC_FAMILIES_FAILED", "Lỗi tải họ Thanh phù", "Không thể tải danh sách các cụm Thanh phù Hán Việt.")
		return
	}
	writeJSON(w, http.StatusOK, "public, max-age=86400", items)
}

func (h *Handler) HandleRadicals(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query().Get("q")
	if utf8.RuneCountInString(q) > maxKanjiQueryRunes {
		writeProblem(w, r, http.StatusBadRequest, "QUERY_TOO_LONG", "Từ khóa quá dài", "Từ khóa lọc chữ Hán tối đa 200 ký tự.")
		return
	}

	var rads []string
	seen := make(map[string]struct{}, maxKanjiRadicals)
	for _, raw := range r.URL.Query()["radicals"] {
		for _, part := range strings.Split(raw, ",") {
			t := strings.TrimSpace(part)
			if t == "" {
				continue
			}
			if _, ok := seen[t]; ok {
				continue
			}
			seen[t] = struct{}{}
			rads = append(rads, t)
			if len(rads) >= maxKanjiRadicals {
				break
			}
		}
		if len(rads) >= maxKanjiRadicals {
			break
		}
	}
	if len(rads) > 0 {
		limit := 30
		if l, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && l > 0 {
			limit = l
		}
		res, err := h.repo.Search(r.Context(), "kanji", q, "auto", r.URL.Query().Get("jlpt"), "", rads, limit)
		if err != nil {
			writeProblem(w, r, http.StatusInternalServerError, "KANJI_RADICAL_SEARCH_FAILED", "Lỗi lọc chữ Hán theo bộ thủ", "Không thể lọc chữ Hán theo tổ hợp bộ thủ lúc này.")
			return
		}
		writeJSON(w, http.StatusOK, "public, max-age=3600", res)
		return
	}

	items, err := h.repo.ListRadicals(r.Context())
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "RADICALS_FETCH_FAILED", "Lỗi tải danh sách bộ thủ", "Không thể tải danh sách bộ thủ.")
		return
	}
	writeJSON(w, http.StatusOK, "public, max-age=86400", items)
}

func (h *Handler) HandleGetKanji(w http.ResponseWriter, r *http.Request) {
	ch := decodeCharParam(r)
	entry, err := h.repo.GetKanjiByChar(r.Context(), ch)
	if errors.Is(err, sql.ErrNoRows) {
		writeProblem(w, r, http.StatusNotFound, "KANJI_NOT_FOUND", "Không tìm thấy chữ Hán", "Chữ Hán yêu cầu chưa có trong cơ sở dữ liệu.")
		return
	}
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "KANJI_FETCH_FAILED", "Lỗi tải chi tiết chữ Hán", "Không thể tải thông tin chữ Hán lúc này.")
		return
	}
	if entry == nil {
		writeProblem(w, r, http.StatusNotFound, "KANJI_NOT_FOUND", "Không tìm thấy chữ Hán", "Chữ Hán yêu cầu chưa có trong cơ sở dữ liệu.")
		return
	}
	writeJSON(w, http.StatusOK, "public, max-age=86400", entry)
}

func (h *Handler) HandleGetKanjiVG(w http.ResponseWriter, r *http.Request) {
	ch := decodeCharParam(r)
	entry, err := h.repo.GetKanjiByChar(r.Context(), ch)
	if errors.Is(err, sql.ErrNoRows) {
		writeProblem(w, r, http.StatusNotFound, "KANJIVG_NOT_FOUND", "Không tìm thấy vector nét viết KanjiVG", "Chữ Hán yêu cầu chưa có dữ liệu nét viết KanjiVG.")
		return
	}
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "KANJIVG_FETCH_FAILED", "Lỗi tải nét viết KanjiVG", "Không thể tải vector nét viết chữ Hán.")
		return
	}
	if entry == nil || entry.KanjiVG == nil {
		writeProblem(w, r, http.StatusNotFound, "KANJIVG_NOT_FOUND", "Không tìm thấy vector nét viết KanjiVG", "Chữ Hán yêu cầu chưa có dữ liệu nét viết KanjiVG.")
		return
	}
	writeJSON(w, http.StatusOK, "public, max-age=86400", entry.KanjiVG)
}
