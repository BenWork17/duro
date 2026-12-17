package dict

import (
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

const (
	maxDictQueryRunes = 200
	maxDictRadicals   = 12
)

// Handler serves /api/v1/dict HTTP routes over Chi v5.
type Handler struct {
	repo *Repository
}

// NewHandler creates a new dictionary HTTP handler backed by Repository.
func NewHandler(repo *Repository) *Handler {
	return &Handler{repo: repo}
}

// Routes returns the Chi router mounted under /api/v1/dict.
func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()

	r.Get("/search", h.HandleSearch)
	r.Get("/suggest", h.HandleSuggest)
	r.Get("/entry/{type}/{id}", h.HandleGetEntry)
	r.Get("/radicals", h.HandleListRadicals)
	r.Get("/grammar-clusters", h.HandleListGrammarClusters)
	r.Get("/reading", h.HandleListReading)
	r.Get("/reading/{slug}", h.HandleGetReading)
	r.Get("/jlpt", h.HandleListJlptExams)
	r.Get("/jlpt/{id}", h.HandleGetJlptExam)
	r.Get("/daily", h.HandleDaily)
	r.Post("/convert-name", h.HandleConvertName)
	r.Get("/convert-name", h.HandleConvertName)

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

func parseQueryParam(r *http.Request) string {
	q := r.URL.Query().Get("q")
	if q == "" {
		q = r.URL.Query().Get("query")
	}
	return q
}

func parseLimitParam(r *http.Request, def int) int {
	raw := strings.TrimSpace(r.URL.Query().Get("limit"))
	if raw == "" {
		return def
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n <= 0 {
		return def
	}
	return n
}

func parseRadicalsParam(r *http.Request) []string {
	var out []string
	seen := make(map[string]struct{}, maxDictRadicals)
	for _, raw := range r.URL.Query()["radicals"] {
		for _, part := range strings.Split(raw, ",") {
			t := strings.TrimSpace(part)
			if t == "" {
				continue
			}
			if _, exists := seen[t]; exists {
				continue
			}
			seen[t] = struct{}{}
			out = append(out, t)
			if len(out) >= maxDictRadicals {
				return out
			}
		}
	}
	return out
}

func decodeURLParam(r *http.Request, key string) string {
	raw := chi.URLParam(r, key)
	if unescaped, err := url.PathUnescape(raw); err == nil {
		return unescaped
	}
	return raw
}

func (h *Handler) HandleSearch(w http.ResponseWriter, r *http.Request) {
	qp := r.URL.Query()
	tab := qp.Get("tab")
	query := parseQueryParam(r)
	if utf8.RuneCountInString(query) > maxDictQueryRunes {
		writeProblem(w, r, http.StatusBadRequest, "QUERY_TOO_LONG", "Từ khóa tìm kiếm quá dài", "Từ khóa tra cứu tối đa 200 ký tự.")
		return
	}
	dir := qp.Get("dir")
	jlpt := qp.Get("jlpt")
	axis := qp.Get("axis")
	radicals := parseRadicalsParam(r)
	limit := parseLimitParam(r, 20)

	res, err := h.repo.Search(r.Context(), tab, query, dir, jlpt, axis, radicals, limit)
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "DICT_SEARCH_FAILED", "Lỗi truy vấn từ điển", "Không thể thực hiện tìm kiếm từ điển lúc này.")
		return
	}
	w.Header().Set("X-Response-Time-Us", strconv.FormatInt(res.TookMicroseconds, 10))
	writeJSON(w, http.StatusOK, "public, max-age=3600", res)
}

func (h *Handler) HandleSuggest(w http.ResponseWriter, r *http.Request) {
	query := parseQueryParam(r)
	if utf8.RuneCountInString(query) > maxDictQueryRunes {
		writeProblem(w, r, http.StatusBadRequest, "QUERY_TOO_LONG", "Từ khóa gợi ý quá dài", "Từ khóa tra cứu tối đa 200 ký tự.")
		return
	}
	limit := parseLimitParam(r, 10)

	res, err := h.repo.Suggest(r.Context(), query, limit)
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "DICT_SUGGEST_FAILED", "Lỗi gợi ý từ khóa", "Không thể lấy gợi ý tìm kiếm lúc này.")
		return
	}
	w.Header().Set("X-Response-Time-Us", strconv.FormatInt(res.TookMicroseconds, 10))
	writeJSON(w, http.StatusOK, "public, max-age=3600", res)
}

func (h *Handler) HandleGetEntry(w http.ResponseWriter, r *http.Request) {
	entryType := strings.ToLower(strings.TrimSpace(decodeURLParam(r, "type")))
	id := strings.TrimSpace(decodeURLParam(r, "id"))

	switch entryType {
	case "vocab", "word", "vocabulary":
		entry, err := h.repo.GetVocabByID(r.Context(), id)
		if errors.Is(err, sql.ErrNoRows) {
			writeProblem(w, r, http.StatusNotFound, "VOCAB_NOT_FOUND", "Không tìm thấy mục từ vựng", "Mục từ vựng yêu cầu không tồn tại trong kho dữ liệu.")
			return
		}
		if err != nil {
			writeProblem(w, r, http.StatusInternalServerError, "VOCAB_FETCH_FAILED", "Lỗi đọc từ vựng", "Không thể đọc chi tiết từ vựng.")
			return
		}
		writeJSON(w, http.StatusOK, "public, max-age=86400", entry)

	case "kanji":
		entry, err := h.repo.GetKanjiByChar(r.Context(), id)
		if errors.Is(err, sql.ErrNoRows) {
			writeProblem(w, r, http.StatusNotFound, "KANJI_NOT_FOUND", "Không tìm thấy Hán tự", "Chữ Hán yêu cầu chưa có trong kho dữ liệu.")
			return
		}
		if err != nil {
			writeProblem(w, r, http.StatusInternalServerError, "KANJI_FETCH_FAILED", "Lỗi đọc Hán tự", "Không thể đọc chi tiết chữ Hán.")
			return
		}
		writeJSON(w, http.StatusOK, "public, max-age=86400", entry)

	case "grammar":
		entry, err := h.repo.GetGrammarByID(r.Context(), id)
		if errors.Is(err, sql.ErrNoRows) {
			writeProblem(w, r, http.StatusNotFound, "GRAMMAR_NOT_FOUND", "Không tìm thấy mẫu ngữ pháp", "Mẫu ngữ pháp yêu cầu không tồn tại trong kho dữ liệu.")
			return
		}
		if err != nil {
			writeProblem(w, r, http.StatusInternalServerError, "GRAMMAR_FETCH_FAILED", "Lỗi đọc ngữ pháp", "Không thể đọc chi tiết mẫu ngữ pháp.")
			return
		}
		writeJSON(w, http.StatusOK, "public, max-age=86400", entry)

	default:
		writeProblem(w, r, http.StatusBadRequest, "INVALID_ENTRY_TYPE", "Loại mục từ không hợp lệ", "Loại mục từ phải là vocab, kanji hoặc grammar.")
	}
}

func (h *Handler) HandleListRadicals(w http.ResponseWriter, r *http.Request) {
	items, err := h.repo.ListRadicals(r.Context())
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "RADICALS_FETCH_FAILED", "Lỗi tải danh sách bộ thủ", "Không thể tải danh sách bộ thủ.")
		return
	}
	writeJSON(w, http.StatusOK, "public, max-age=86400", items)
}

func (h *Handler) HandleListGrammarClusters(w http.ResponseWriter, r *http.Request) {
	items, err := h.repo.ListContrastClusters(r.Context())
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "CLUSTERS_FETCH_FAILED", "Lỗi tải ma trận đối chiếu ngữ pháp", "Không thể tải ma trận đối chiếu ngữ pháp.")
		return
	}
	writeJSON(w, http.StatusOK, "public, max-age=86400", items)
}

func (h *Handler) HandleListReading(w http.ResponseWriter, r *http.Request) {
	tier := strings.TrimSpace(r.URL.Query().Get("tier"))
	jlpt := strings.TrimSpace(r.URL.Query().Get("jlpt"))
	items, err := h.repo.ListReadingArticlesFiltered(r.Context(), tier, jlpt)
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "READING_LIST_FAILED", "Lỗi tải danh sách bài đọc", "Không thể tải danh sách bài báo tiếng Nhật.")
		return
	}
	writeJSON(w, http.StatusOK, "public, max-age=3600", items)
}

func (h *Handler) HandleGetReading(w http.ResponseWriter, r *http.Request) {
	slug := decodeURLParam(r, "slug")
	art, err := h.repo.GetReadingArticle(r.Context(), slug)
	if errors.Is(err, sql.ErrNoRows) {
		writeProblem(w, r, http.StatusNotFound, "READING_NOT_FOUND", "Không tìm thấy bài đọc", "Bài đọc tiếng Nhật yêu cầu không tồn tại.")
		return
	}
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "READING_FETCH_FAILED", "Lỗi đọc bài báo", "Không thể tải nội dung bài báo.")
		return
	}
	writeJSON(w, http.StatusOK, "private, no-store", art)
}

func (h *Handler) HandleListJlptExams(w http.ResponseWriter, r *http.Request) {
	level := strings.TrimSpace(r.URL.Query().Get("level"))
	items, err := h.repo.ListJlptExamsFiltered(r.Context(), level)
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "JLPT_LIST_FAILED", "Lỗi tải danh sách đề thi", "Không thể tải danh sách đề thi thử JLPT.")
		return
	}
	writeJSON(w, http.StatusOK, "public, max-age=3600", items)
}

func (h *Handler) HandleGetJlptExam(w http.ResponseWriter, r *http.Request) {
	id := decodeURLParam(r, "id")
	exam, err := h.repo.GetJlptExam(r.Context(), id)
	if errors.Is(err, sql.ErrNoRows) {
		writeProblem(w, r, http.StatusNotFound, "JLPT_EXAM_NOT_FOUND", "Không tìm thấy đề thi", "Đề thi thử JLPT yêu cầu không tồn tại.")
		return
	}
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "JLPT_FETCH_FAILED", "Lỗi tải đề thi", "Không thể tải chi tiết đề thi thử JLPT.")
		return
	}
	writeJSON(w, http.StatusOK, "private, no-store", exam)
}

func (h *Handler) HandleConvertName(w http.ResponseWriter, r *http.Request) {
	var fullName string
	if r.Method == http.MethodGet {
		fullName = r.URL.Query().Get("name")
		if fullName == "" {
			fullName = r.URL.Query().Get("fullName")
		}
	} else {
		var req contracts.NameConvertRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				writeProblem(w, r, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn", "Kích thước yêu cầu vượt quá giới hạn cho phép.")
				return
			}
			writeProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Dữ liệu gửi lên không hợp lệ", "Vui lòng truyền JSON có trường fullName.")
			return
		}
		fullName = req.FullName
	}

	if len([]rune(fullName)) > 120 {
		writeProblem(w, r, http.StatusBadRequest, "NAME_TOO_LONG", "Họ tên quá dài", "Họ tên tối đa 120 ký tự.")
		return
	}

	res := ConvertVietnameseName(fullName)
	writeJSON(w, http.StatusOK, "public, max-age=86400", res)
}

func (h *Handler) HandleDaily(w http.ResponseWriter, r *http.Request) {
	jlpt := normalizeJLPT(r.URL.Query().Get("jlpt"))
	vocabRes, err := h.repo.Search(r.Context(), "vocab", "", "auto", jlpt, "", nil, 12)
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "DAILY_FETCH_FAILED", "Lỗi tải từ vựng hôm nay", "Không thể tải từ vựng mỗi ngày.")
		return
	}
	kanjiRes, err := h.repo.Search(r.Context(), "kanji", "", "auto", jlpt, "", nil, 12)
	if err != nil {
		writeProblem(w, r, http.StatusInternalServerError, "DAILY_FETCH_FAILED", "Lỗi tải Hán tự hôm nay", "Không thể tải Hán tự mỗi ngày.")
		return
	}

	dayOffset := time.Now().UTC().YearDay()
	var dailyVocab *contracts.VocabEntry
	var dailyKanji *contracts.KanjiEntry
	if len(vocabRes.VocabItems) > 0 {
		v := vocabRes.VocabItems[dayOffset%len(vocabRes.VocabItems)]
		dailyVocab = &v
	}
	if len(kanjiRes.KanjiItems) > 0 {
		k := kanjiRes.KanjiItems[dayOffset%len(kanjiRes.KanjiItems)]
		dailyKanji = &k
	}

	writeJSON(w, http.StatusOK, "public, max-age=1800", map[string]any{
		"date":  time.Now().UTC().Format("2006-01-02"),
		"vocab": dailyVocab,
		"kanji": dailyKanji,
	})
}
