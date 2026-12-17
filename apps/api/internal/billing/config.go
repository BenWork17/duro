// Package billing implements Duro's Free / Pro / Ultra (Vĩnh viễn) entitlement engine,
// lock-free atomic system settings & kill-switch (billingEnabled), atomic usage counters,
// redemption codes, BYOK key verification, and billing audit events.
package billing

import (
	"crypto/rand"
	"encoding/hex"
	"os"
	"strings"

	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

const (
	SettingKeyBillingConfig = "billing_config"

	TierGuest = "guest"
	TierFree  = "free"
	TierPro   = "pro"
	TierUltra = "ultra"

	PlanStatusActive  = "active"
	PlanStatusExpired = "expired"
	PlanStatusRevoked = "revoked"

	MetricAICredits         = "ai_credits"
	MetricKanjiPDFPages     = "kanji_pdf_pages"
	MetricLeechSessions     = "leech_sessions"
	MetricSrsRecallSessions = "srs_recall_sessions"

	PeriodDay   = "day"
	PeriodWeek  = "week"
	PeriodMonth = "month"

	// Canonical camelCase entitlement feature keys (1:1 with apps/web).
	FeatureCloudSync              = "cloudSync"
	FeatureUnlimitedSrs           = "unlimitedSrs"
	FeatureUnlimitedNotebooks     = "unlimitedNotebooks"
	FeatureFsrsCustomRetention    = "fsrsCustomRetention"
	FeatureFullKnowledgeGraph     = "fullKnowledgeGraph"
	FeatureUnlimitedLeechClinic   = "unlimitedLeechClinic"
	FeatureVacationFreeze         = "vacationFreeze"
	FeatureByodUnlimited          = "byodUnlimited"
	FeatureKanjiAllLevels         = "kanjiAllLevels"
	FeatureKanjiPdfClean          = "kanjiPdfClean"
	FeatureReadingAllArticles     = "readingAllArticles"
	FeatureReadingShadowingSpeeds = "readingShadowingSpeeds"
	FeatureJlptAllExams           = "jlptAllExams"
	FeatureTranslate5000Chars     = "translate5000Chars"
	FeatureAiAllScenarios         = "aiAllScenarios"
	FeatureAiRegisterUnlimited    = "aiRegisterUnlimited"
	FeatureAiSrsRecallUnlimited   = "aiSrsRecallUnlimited"
	FeatureByokAi                 = "byokAi"
)

var allFeatureKeys = []string{
	FeatureCloudSync,
	FeatureUnlimitedSrs,
	FeatureUnlimitedNotebooks,
	FeatureFsrsCustomRetention,
	FeatureFullKnowledgeGraph,
	FeatureUnlimitedLeechClinic,
	FeatureVacationFreeze,
	FeatureByodUnlimited,
	FeatureKanjiAllLevels,
	FeatureKanjiPdfClean,
	FeatureReadingAllArticles,
	FeatureReadingShadowingSpeeds,
	FeatureJlptAllExams,
	FeatureTranslate5000Chars,
	FeatureAiAllScenarios,
	FeatureAiRegisterUnlimited,
	FeatureAiSrsRecallUnlimited,
	FeatureByokAi,
}

// ConfigSnapshot is an immutable snapshot swapped atomically via atomic.Pointer for <1µs lock-free reads.
type ConfigSnapshot struct {
	Settings      contracts.BillingSettings
	ConfigVersion int64
	UpdatedAt     string
	UpdatedBy     string
}

// DefaultBillingSettings builds the canonical default settings.
// billingEnabled defaults to false unless DURO_BILLING_DEFAULT_ENABLED=true is set on initial bootstrap.
func DefaultBillingSettings() contracts.BillingSettings {
	defaultEnabled := strings.EqualFold(strings.TrimSpace(os.Getenv("DURO_BILLING_DEFAULT_ENABLED")), "true")
	return contracts.BillingSettings{
		BillingEnabled:            defaultEnabled,
		FreeModeBannerEnabled:     true,
		FreeModeBannerTextVi:      "Duro đang mở Toàn quyền Miễn phí (All-Access) cho mọi học viên — học không giới hạn FSRS, Kanji, Đọc báo, JLPT & AI Sensei!",
		FreeModeGlobalAiDailyCap:  60,
		MaintenanceMode:           false,
		MaintenanceMessageVi:      "",
		GlobalAnnouncementEnabled: false,
		GlobalAnnouncementTextVi:  "",
		RegistrationEnabled:       true,
		Plans: contracts.TierPlansConfig{
			Guest: contracts.PlanLimits{
				MaxSrsCards:             50,
				MaxNotebooks:            2,
				AiCreditsDaily:          5,
				AiCreditsMonthly:        50,
				MaxTranslateChars:       800,
				KanjiPdfPagesDaily:      1,
				LeechSessionsWeekly:     1,
				SrsRecallSessionsWeekly: 1,
				ByodMaxEntries:          100,
				ReadingArticlesVisible:  3,
				JlptExamsPerLevel:       1,
			},
			Free: contracts.PlanLimits{
				MaxSrsCards:             300,
				MaxNotebooks:            5,
				AiCreditsDaily:          15,
				AiCreditsMonthly:        200,
				MaxTranslateChars:       800,
				KanjiPdfPagesDaily:      2,
				LeechSessionsWeekly:     3,
				SrsRecallSessionsWeekly: 3,
				ByodMaxEntries:          300,
				ReadingArticlesVisible:  5,
				JlptExamsPerLevel:       1,
			},
			Pro: contracts.PlanLimits{
				MaxSrsCards:             -1,
				MaxNotebooks:            -1,
				AiCreditsDaily:          120,
				AiCreditsMonthly:        2500,
				MaxTranslateChars:       5000,
				KanjiPdfPagesDaily:      -1,
				LeechSessionsWeekly:     -1,
				SrsRecallSessionsWeekly: -1,
				ByodMaxEntries:          -1,
				ReadingArticlesVisible:  -1,
				JlptExamsPerLevel:       -1,
			},
			Ultra: contracts.PlanLimits{
				MaxSrsCards:             -1,
				MaxNotebooks:            -1,
				AiCreditsDaily:          300,
				AiCreditsMonthly:        6000,
				MaxTranslateChars:       5000,
				KanjiPdfPagesDaily:      -1,
				LeechSessionsWeekly:     -1,
				SrsRecallSessionsWeekly: -1,
				ByodMaxEntries:          -1,
				ReadingArticlesVisible:  -1,
				JlptExamsPerLevel:       -1,
			},
		},
		Pricing: contracts.PricingDisplay{
			Currency:         "VND",
			ProMonthlyVnd:    49000,
			ProYearlyVnd:     399000,
			UltraLifetimeVnd: 1290000,
			SupportEmail:     "support@duro.vn",
			UpgradeNoteVi:    "Kích hoạt ngay bằng mã nâng cấp (Redeem Code) hoặc liên hệ Quản trị viên Duro.",
		},
	}
}

// NormalizePlanTier canonicalizes stored DB plan_tier ("free" | "pro" | "ultra").
func NormalizePlanTier(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case TierFree:
		return TierFree, true
	case TierPro:
		return TierPro, true
	case TierUltra:
		return TierUltra, true
	default:
		return "", false
	}
}

// NormalizePlanStatus canonicalizes stored DB plan_status ("active" | "expired" | "revoked").
func NormalizePlanStatus(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "", PlanStatusActive:
		return PlanStatusActive, true
	case PlanStatusExpired:
		return PlanStatusExpired, true
	case PlanStatusRevoked:
		return PlanStatusRevoked, true
	default:
		return "", false
	}
}

// NormalizeRedeemCode uppercases, trims, and validates a redemption code string.
func NormalizeRedeemCode(raw string) string {
	s := strings.ToUpper(strings.TrimSpace(raw))
	s = strings.ReplaceAll(s, " ", "")
	return s
}

func generateRedeemCode(tier string) (string, error) {
	var buf [6]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", err
	}
	h := strings.ToUpper(hex.EncodeToString(buf[:]))
	prefix := "PRO"
	if tier == TierUltra {
		prefix = "ULT"
	}
	return "DURO-" + prefix + "-" + h[0:4] + "-" + h[4:8] + "-" + h[8:12], nil
}

func sanitizeBillingSettings(cfg contracts.BillingSettings) contracts.BillingSettings {
	def := DefaultBillingSettings()
	if cfg.FreeModeGlobalAiDailyCap < 0 {
		cfg.FreeModeGlobalAiDailyCap = def.FreeModeGlobalAiDailyCap
	}
	if cfg.FreeModeGlobalAiDailyCap > 10000 {
		cfg.FreeModeGlobalAiDailyCap = 10000
	}
	if strings.TrimSpace(cfg.Pricing.Currency) == "" {
		cfg.Pricing.Currency = "VND"
	}
	fixLimits := func(l, d contracts.PlanLimits) contracts.PlanLimits {
		if l.MaxTranslateChars <= 0 {
			l.MaxTranslateChars = d.MaxTranslateChars
		}
		if l.MaxTranslateChars > 5000 {
			l.MaxTranslateChars = 5000
		}
		return l
	}
	cfg.Plans.Guest = fixLimits(cfg.Plans.Guest, def.Plans.Guest)
	cfg.Plans.Free = fixLimits(cfg.Plans.Free, def.Plans.Free)
	cfg.Plans.Pro = fixLimits(cfg.Plans.Pro, def.Plans.Pro)
	cfg.Plans.Ultra = fixLimits(cfg.Plans.Ultra, def.Plans.Ultra)
	return cfg
}
