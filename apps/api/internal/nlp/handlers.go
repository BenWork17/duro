package nlp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/billing"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
)

const (
	MaxHeadwordRunes  = 64
	MaxDeinflectRunes = 64
	MaxNameRunes      = 120
)

// NameConverterFunc optionally bridges Vietnamese -> Katakana name conversion on /nlp/convert-name.
type NameConverterFunc func(fullName string) contracts.NameConvertResponse

// Handler serves /api/v1/nlp/* endpoints.
type Handler struct {
	tok           *Tokenizer
	deinflector   *Deinflector
	dict          DictLookup
	nameConverter NameConverterFunc
	authMW        *auth.Middleware
	billing       *billing.Store
}

// NewHandler creates the NLP HTTP handler.
func NewHandler(tok *Tokenizer, deinflector *Deinflector, dict DictLookup, nameConverter NameConverterFunc) *Handler {
	if deinflector == nil {
		deinflector = NewDeinflector(dict, tok)
	}
	return &Handler{
		tok:           tok,
		deinflector:   deinflector,
		dict:          dict,
		nameConverter: nameConverter,
	}
}

// SetAuthBilling wires OptionalAuth and billing entitlements onto the NLP handler.
func (h *Handler) SetAuthBilling(authMW *auth.Middleware, billingStore *billing.Store) *Handler {
	h.authMW = authMW
	h.billing = billingStore
	return h
}

// Routes returns the Chi sub-router mounted at /api/v1/nlp.
func (h *Handler) Routes() chi.Router {
	r := chi.NewRouter()
	if h.authMW != nil {
		r.Use(h.authMW.OptionalAuth)
	}
	r.Post("/tokenize", h.HandleTokenize)
	r.Post("/analyze", h.HandleTokenize) // Alias for morphological analysis
	r.Post("/conjugate", h.HandleConjugate)
	r.Get("/deinflect", h.HandleDeinflectGet)
	r.Post("/deinflect", h.HandleDeinflectPost)
	if h.nameConverter != nil {
		r.Post("/convert-name", h.HandleConvertName)
	}
	return r
}

// HandleTokenize serves POST /tokenize and POST /analyze.
func (h *Handler) HandleTokenize(w http.ResponseWriter, r *http.Request) {
	if h.tok == nil || !h.tok.Ready() {
		writeNLPProblem(w, r, http.StatusServiceUnavailable, "NLP_NOT_READY", "Bộ tách từ chưa sẵn sàng", "Động cơ hình thái học Kagome đang khởi tạo, vui lòng thử lại sau giây lát.")
		return
	}

	var req contracts.TokenizeRequest
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&req); err != nil {
		if writeMaxBytesNLP(w, r, err) {
			return
		}
		writeNLPProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Payload JSON không hợp lệ", "Không thể đọc dữ liệu văn bản cần phân tích.")
		return
	}

	if h.billing != nil {
		var userPtr *contracts.AuthUser
		if u, ok := auth.UserFromContext(r.Context()); ok {
			uCopy := u
			userPtr = &uCopy
		}
		snap := h.billing.Snapshot()
		ent := billing.ResolveEntitlements(snap.Settings, snap.ConfigVersion, userPtr, contracts.UsageSnapshot{}, time.Now().UTC())
		if ent.BillingEnabled && ent.Limits.MaxTranslateChars > 0 {
			if utf8.RuneCountInString(req.Text) > ent.Limits.MaxTranslateChars {
				writeNLPProblem(
					w, r, http.StatusPaymentRequired,
					"BILLING_TRANSLATE_LIMIT_EXCEEDED",
					"Vượt giới hạn số ký tự của gói hiện tại",
					fmt.Sprintf("Gói hiện tại cho phép phân tích tối đa %d ký tự mỗi lần. Nâng cấp Pro hoặc Ultra để mở khóa 5.000 ký tự.", ent.Limits.MaxTranslateChars),
				)
				return
			}
		}
	}

	resp, err := h.tok.Tokenize(r.Context(), req, h.dict)
	if err != nil {
		switch {
		case errors.Is(err, ErrEmptyText):
			writeNLPProblem(w, r, http.StatusBadRequest, "EMPTY_TEXT", "Văn bản trống", "Vui lòng nhập câu hoặc đoạn văn tiếng Nhật cần tách từ.")
		case errors.Is(err, ErrTextTooLong):
			writeNLPProblem(w, r, http.StatusBadRequest, "TEXT_TOO_LONG", "Văn bản vượt quá 5.000 ký tự", "Mỗi lượt tách từ hỗ trợ tối đa 5.000 ký tự để đảm bảo phản hồi tức thì dưới 4ms.")
		case errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded):
			writeNLPProblem(w, r, http.StatusRequestTimeout, "TOKENIZE_TIMEOUT", "Quá thời gian phân tích", "Yêu cầu phân tích văn bản đã bị hủy hoặc quá thời gian xử lý.")
		default:
			writeNLPProblem(w, r, http.StatusInternalServerError, "TOKENIZE_FAILED", "Lỗi phân tích hình thái học", "Không thể hoàn tất phân tích hình thái học lúc này. Vui lòng thử lại sau.")
		}
		return
	}

	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, resp)
}

// HandleConjugate serves POST /conjugate returning all 15 deterministic conjugation forms.
func (h *Handler) HandleConjugate(w http.ResponseWriter, r *http.Request) {
	var req contracts.ConjugateRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		if writeMaxBytesNLP(w, r, err) {
			return
		}
		writeNLPProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Payload JSON không hợp lệ", "Không thể đọc thông tin từ cần chia thể.")
		return
	}

	headword := strings.TrimSpace(req.Headword)
	if headword == "" {
		writeNLPProblem(w, r, http.StatusBadRequest, "EMPTY_HEADWORD", "Thiếu từ nguyên mẫu", "Vui lòng truyền trường headword (ví dụ: 食べる, 書く, 高い).")
		return
	}
	if utf8.RuneCountInString(headword) > MaxHeadwordRunes {
		writeNLPProblem(w, r, http.StatusBadRequest, "HEADWORD_TOO_LONG", "Từ nguyên mẫu quá dài", "Từ cần chia thể không được vượt quá 64 ký tự.")
		return
	}

	reading := strings.TrimSpace(req.ReadingHira)
	if utf8.RuneCountInString(reading) > MaxHeadwordRunes {
		writeNLPProblem(w, r, http.StatusBadRequest, "READING_TOO_LONG", "Cách đọc quá dài", "Cách đọc không được vượt quá 64 ký tự.")
		return
	}
	posGroup := strings.TrimSpace(req.PosGroup)
	posTag := strings.TrimSpace(req.PosTag)

	// Enrich missing readingHira or posGroup from DictLookup or Kagome IPADIC
	if (reading == "" || posGroup == "") && h.dict != nil {
		if entry, err := h.dict.LookupTerm(r.Context(), headword); err == nil && entry != nil {
			if reading == "" {
				reading = entry.KanaReading
			}
			if posGroup == "" {
				posGroup = entry.PosGroup
			}
			if posTag == "" && len(entry.PosTags) > 0 {
				posTag = strings.Join(entry.PosTags, ",")
			}
		}
	}
	if (reading == "" || posGroup == "") && h.tok != nil && h.tok.Ready() {
		_, probedRead, probedGroup := h.tok.ProbeWord(headword)
		if reading == "" {
			reading = probedRead
		}
		if posGroup == "" {
			posGroup = probedGroup
		}
	}
	if reading == "" {
		reading = KatakanaToHiragana(headword)
	}

	normalizedGroup := NormalizePosGroup(headword, reading, posGroup, posTag)
	if normalizedGroup == "" {
		writeNLPProblem(w, r, http.StatusUnprocessableEntity, "UNSUPPORTED_POS", "Không thể chia thể cho từ này", "Chỉ hỗ trợ chia 15 thể cho Động từ (godan, ichidan, suru, kuru) và Tính từ (adj-i, adj-na).")
		return
	}
	forms := Conjugate(headword, reading, normalizedGroup, posTag)
	if len(forms) == 0 {
		writeNLPProblem(w, r, http.StatusUnprocessableEntity, "UNSUPPORTED_POS", "Không thể chia thể cho từ này", "Chỉ hỗ trợ chia 15 thể cho Động từ (godan, ichidan, suru, kuru) và Tính từ (adj-i, adj-na).")
		return
	}

	w.Header().Set("Cache-Control", "public, max-age=86400")
	writeJSON(w, http.StatusOK, contracts.ConjugateResponse{
		Headword:    headword,
		ReadingHira: KatakanaToHiragana(reading),
		PosGroup:    normalizedGroup,
		Forms:       forms,
	})
}

// HandleDeinflectGet serves GET /deinflect?q=...
func (h *Handler) HandleDeinflectGet(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if q == "" {
		writeNLPProblem(w, r, http.StatusBadRequest, "EMPTY_QUERY", "Thiếu tham số q", "Vui lòng truyền từ đã chia qua tham số ?q= (ví dụ: ?q=食べさせられなかった).")
		return
	}
	if utf8.RuneCountInString(q) > MaxDeinflectRunes {
		writeNLPProblem(w, r, http.StatusBadRequest, "QUERY_TOO_LONG", "Từ cần phân tích quá dài", "Từ khôi phục nguyên mẫu không được vượt quá 64 ký tự.")
		return
	}
	h.respondDeinflect(w, r, q)
}

// HandleDeinflectPost serves POST /deinflect with {"q": "..."} or {"surface": "..."}.
func (h *Handler) HandleDeinflectPost(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Q       string `json:"q"`
		Query   string `json:"query"`
		Surface string `json:"surface"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		if writeMaxBytesNLP(w, r, err) {
			return
		}
		writeNLPProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Payload JSON không hợp lệ", "Không thể đọc từ cần khôi phục nguyên mẫu.")
		return
	}
	q := strings.TrimSpace(body.Q)
	if q == "" {
		q = strings.TrimSpace(body.Surface)
	}
	if q == "" {
		q = strings.TrimSpace(body.Query)
	}
	if q == "" {
		writeNLPProblem(w, r, http.StatusBadRequest, "EMPTY_QUERY", "Thiếu từ cần phân tích", "Vui lòng truyền trường q hoặc surface.")
		return
	}
	if utf8.RuneCountInString(q) > MaxDeinflectRunes {
		writeNLPProblem(w, r, http.StatusBadRequest, "QUERY_TOO_LONG", "Từ cần phân tích quá dài", "Từ khôi phục nguyên mẫu không được vượt quá 64 ký tự.")
		return
	}
	h.respondDeinflect(w, r, q)
}

func (h *Handler) respondDeinflect(w http.ResponseWriter, r *http.Request, q string) {
	var chain *contracts.DeinflectionChain
	if h.deinflector != nil {
		chain = h.deinflector.Deinflect(r.Context(), q)
	}
	if chain == nil {
		chain = &contracts.DeinflectionChain{
			Surface: q,
			ChainVi: []string{},
		}
	}
	w.Header().Set("Cache-Control", "public, max-age=3600")
	writeJSON(w, http.StatusOK, chain)
}

// HandleConvertName serves POST /convert-name when NameConverterFunc is wired.
func (h *Handler) HandleConvertName(w http.ResponseWriter, r *http.Request) {
	if h.nameConverter == nil {
		writeNLPProblem(w, r, http.StatusNotImplemented, "NOT_CONFIGURED", "Chưa cấu hình bộ chuyển tên", "Dịch vụ chuyển đổi tên chưa được gắn kết.")
		return
	}
	var req contracts.NameConvertRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		if writeMaxBytesNLP(w, r, err) {
			return
		}
		writeNLPProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Payload JSON không hợp lệ", "Vui lòng nhập họ và tên tiếng Việt cần chuyển sang Katakana.")
		return
	}
	fullName := strings.TrimSpace(req.FullName)
	if fullName == "" {
		writeNLPProblem(w, r, http.StatusBadRequest, "EMPTY_NAME", "Thiếu họ tên tiếng Việt", "Vui lòng nhập họ và tên tiếng Việt cần chuyển sang Katakana.")
		return
	}
	if utf8.RuneCountInString(fullName) > MaxNameRunes {
		writeNLPProblem(w, r, http.StatusBadRequest, "NAME_TOO_LONG", "Họ tên quá dài", "Họ và tên tiếng Việt không được vượt quá 120 ký tự.")
		return
	}
	resp := h.nameConverter(fullName)
	w.Header().Set("Cache-Control", "public, max-age=86400")
	writeJSON(w, http.StatusOK, resp)
}

func writeMaxBytesNLP(w http.ResponseWriter, r *http.Request, err error) bool {
	var maxErr *http.MaxBytesError
	if errors.As(err, &maxErr) {
		writeNLPProblem(w, r, http.StatusRequestEntityTooLarge, "PAYLOAD_TOO_LARGE", "Dữ liệu gửi lên quá lớn", "Kích thước yêu cầu vượt quá giới hạn cho phép.")
		return true
	}
	return false
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeNLPProblem(w http.ResponseWriter, r *http.Request, status int, code, title, detailVi string) {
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
