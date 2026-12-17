package billing

import (
	"net/http"
	"strings"
	"time"

	"github.com/BenWork17/duro/apps/api/internal/auth"
	"github.com/BenWork17/duro/apps/api/internal/contracts"
)

// ResolveEntitlements deterministically computes EffectiveEntitlements from BillingSettings,
// the user's stored plan (or nil for Guest), current usage counters, and current UTC time.
//
// Invariants:
//   - When !cfg.BillingEnabled (All-Access Mode): EffectiveTier is "ultra", AllAccessMode is true,
//     all features are enabled (cloudSync only when authenticated), limits are unlocked (-1) except
//     AiCreditsDaily = cfg.FreeModeGlobalAiDailyCap (anti-abuse cap), and stored DB plan metadata is
//     preserved intact for instant restoration if billingEnabled is turned back on.
//   - When cfg.BillingEnabled: Pro plans with planExpiresAt <= now degrade to "free" in real time;
//     Admin role always receives "ultra"; active Ultra receives lifetime "ultra"; Guests receive "guest".
func ResolveEntitlements(
	cfg contracts.BillingSettings,
	version int64,
	user *contracts.AuthUser,
	usage contracts.UsageSnapshot,
	now time.Time,
) contracts.EffectiveEntitlements {
	storedTier := TierGuest
	storedStatus := PlanStatusActive
	planExpiresAt := ""
	isAuthenticated := user != nil && strings.TrimSpace(user.ID) != ""
	isAdmin := isAuthenticated && strings.EqualFold(strings.TrimSpace(user.Role), "admin")

	if isAuthenticated {
		if norm, ok := NormalizePlanTier(user.PlanTier); ok {
			storedTier = norm
		} else {
			storedTier = TierFree
		}
		if st, ok := NormalizePlanStatus(user.PlanStatus); ok {
			storedStatus = st
		} else {
			storedStatus = PlanStatusActive
		}
		planExpiresAt = strings.TrimSpace(user.PlanExpiresAt)

		// Real-time expiry check for Pro subscriptions (never expires Ultra lifetime).
		if storedTier == TierPro && storedStatus == PlanStatusActive && planExpiresAt != "" {
			if expTime, ok := auth.ParseISO(planExpiresAt); ok && !expTime.After(now.UTC()) {
				storedStatus = PlanStatusExpired
			}
		}
	}

	ent := contracts.EffectiveEntitlements{
		BillingEnabled:            cfg.BillingEnabled,
		AllAccessMode:             !cfg.BillingEnabled,
		ConfigVersion:             version,
		StoredTier:                storedTier,
		StoredPlanStatus:          storedStatus,
		PlanExpiresAt:             planExpiresAt,
		Usage:                     usage,
		FreeModeBannerEnabled:     cfg.FreeModeBannerEnabled && !cfg.BillingEnabled,
		FreeModeBannerTextVi:      cfg.FreeModeBannerTextVi,
		MaintenanceMode:           cfg.MaintenanceMode,
		MaintenanceMessageVi:      cfg.MaintenanceMessageVi,
		GlobalAnnouncementEnabled: cfg.GlobalAnnouncementEnabled,
		GlobalAnnouncementTextVi:  cfg.GlobalAnnouncementTextVi,
		RegistrationEnabled:       cfg.RegistrationEnabled,
	}

	// Case A: Kill-switch OFF (All-Access Free Mode)
	if !cfg.BillingEnabled {
		ent.EffectiveTier = TierUltra
		features := make(map[string]bool, len(allFeatureKeys))
		for _, k := range allFeatureKeys {
			features[k] = true
		}
		// Cloud sync still requires signing in to an account.
		features[FeatureCloudSync] = isAuthenticated
		ent.Features = features

		aiDailyCap := cfg.FreeModeGlobalAiDailyCap
		if aiDailyCap <= 0 {
			aiDailyCap = -1
		}
		ent.Limits = contracts.PlanLimits{
			MaxSrsCards:             -1,
			MaxNotebooks:            -1,
			AiCreditsDaily:          aiDailyCap,
			AiCreditsMonthly:        -1,
			MaxTranslateChars:       5000,
			KanjiPdfPagesDaily:      -1,
			LeechSessionsWeekly:     -1,
			SrsRecallSessionsWeekly: -1,
			ByodMaxEntries:          -1,
			ReadingArticlesVisible:  -1,
			JlptExamsPerLevel:       -1,
		}
		return ent
	}

	// Case B: Billing Enforced
	effectiveTier := TierGuest
	switch {
	case !isAuthenticated:
		effectiveTier = TierGuest
	case isAdmin:
		effectiveTier = TierUltra
	case storedTier == TierUltra && storedStatus == PlanStatusActive:
		effectiveTier = TierUltra
	case storedTier == TierPro && storedStatus == PlanStatusActive:
		effectiveTier = TierPro
	default:
		effectiveTier = TierFree
	}

	ent.EffectiveTier = effectiveTier
	ent.Features = buildFeaturesForTier(effectiveTier)
	switch effectiveTier {
	case TierUltra:
		ent.Limits = cfg.Plans.Ultra
	case TierPro:
		ent.Limits = cfg.Plans.Pro
	case TierFree:
		ent.Limits = cfg.Plans.Free
	default:
		ent.Limits = cfg.Plans.Guest
	}
	return ent
}

func buildFeaturesForTier(tier string) map[string]bool {
	features := make(map[string]bool, len(allFeatureKeys))
	for _, k := range allFeatureKeys {
		features[k] = false
	}
	switch tier {
	case TierUltra:
		for _, k := range allFeatureKeys {
			features[k] = true
		}
	case TierPro:
		for _, k := range allFeatureKeys {
			if k != FeatureByokAi {
				features[k] = true
			}
		}
	}
	return features
}

// SubjectForRequest resolves the primary usage counter subject key and an optional secondary
// IP safety key for guests so Vietnam CGNAT/campus Wi-Fi users do not collide on a tight IP cap.
//
// Priority:
//  1. Authenticated user -> ("usr:<user.ID>", "")
//  2. Guest with valid X-Duro-Device-ID -> ("dev:<deviceID>", "ip:<clientIP>")
//  3. Guest without device ID -> ("ip:<clientIP>", "")
func SubjectForRequest(r *http.Request, user *contracts.AuthUser) (primaryKey string, ipSafetyKey string) {
	if user != nil && strings.TrimSpace(user.ID) != "" {
		return "usr:" + strings.TrimSpace(user.ID), ""
	}
	clientIP := auth.ExtractClientIP(r)
	if r != nil {
		if dev := sanitizeDeviceID(r.Header.Get("X-Duro-Device-ID")); dev != "" {
			return "dev:" + dev, "ip:" + clientIP
		}
	}
	return "ip:" + clientIP, ""
}

func sanitizeDeviceID(raw string) string {
	s := strings.TrimSpace(raw)
	if len(s) < 4 || len(s) > 80 {
		return ""
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		valid := (c >= 'a' && c <= 'z') ||
			(c >= 'A' && c <= 'Z') ||
			(c >= '0' && c <= '9') ||
			c == '_' || c == '-' || c == '.' || c == ':'
		if !valid {
			return ""
		}
	}
	return s
}

// IsFreeStarterScenario reports whether a roleplay scenarioId is available on Guest/Free tiers
// when billingEnabled == true. Pro/Ultra unlock all scenarios (aiAllScenarios == true).
func IsFreeStarterScenario(scenarioID string) bool {
	s := strings.ToLower(strings.TrimSpace(scenarioID))
	switch s {
	case "", "konbini_n5", "cafe_n5", "self_intro_n5", "greeting_n5", "daily_n5":
		return true
	default:
		return strings.HasSuffix(s, "_n5")
	}
}
