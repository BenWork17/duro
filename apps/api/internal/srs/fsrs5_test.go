package srs

import (
	"math"
	"testing"
	"time"
)

func TestRetrievabilityPowerLawFormula(t *testing.T) {
	t.Parallel()

	// R(t, S) = (1 + (19/81) * (t / S))^(-0.5)
	// When t == S, R(S, S) MUST equal 0.90 exactly within floating-point precision.
	for _, s := range []float64{0.4, 1.5, 3.173, 15.69, 42.0, 180.0} {
		rAtS := Retrievability(s, s)
		if math.Abs(rAtS-0.90) > 1e-12 {
			t.Fatalf("Retrievability(S=%v, S=%v) = %.15f, want 0.9", s, s, rAtS)
		}
	}

	if got := Retrievability(0, 10.0); got != 1.0 {
		t.Fatalf("Retrievability(0, 10) = %v, want 1.0", got)
	}
	if got := Retrievability(5.0, 0); got != 0.0 {
		t.Fatalf("Retrievability(5, 0) = %v, want 0.0", got)
	}

	// Direct check against manual equation for t=27, S=9:
	// (1 + (19/81)*3)^(-0.5) = (1 + 57/81)^(-0.5) = (138/81)^(-0.5)
	want := math.Pow(1.0+(19.0/81.0)*(27.0/9.0), -0.5)
	got := Retrievability(27.0, 9.0)
	if math.Abs(got-want) > 1e-15 {
		t.Fatalf("Retrievability(27, 9) = %.15f, want %.15f", got, want)
	}
}

func TestNextIntervalInvertsRetrievability(t *testing.T) {
	t.Parallel()

	// At requestRetention = 0.90, NextIntervalFloat(S, 0.90) == S.
	for _, s := range []float64{1.0, 3.173, 10.0, 45.5, 120.0} {
		ivlFloat := NextIntervalFloat(s, 0.90)
		if math.Abs(ivlFloat-s) > 1e-11 {
			t.Fatalf("NextIntervalFloat(%v, 0.90) = %.12f, want %v", s, ivlFloat, s)
		}
	}

	// Higher retention (0.93) produces shorter interval than 0.90; lower retention (0.85) produces longer.
	ivl93 := NextInterval(30.0, 0.93, 365)
	ivl90 := NextInterval(30.0, 0.90, 365)
	ivl85 := NextInterval(30.0, 0.85, 365)
	if !(ivl93 < ivl90 && ivl90 < ivl85) {
		t.Fatalf("expected ivl93(%d) < ivl90(%d) < ivl85(%d)", ivl93, ivl90, ivl85)
	}

	// Clamping to [1, maxInterval].
	if got := NextInterval(0.05, 0.90, 365); got != 1 {
		t.Fatalf("expected minimum interval 1, got %d", got)
	}
	if got := NextInterval(900.0, 0.90, 365); got != 365 {
		t.Fatalf("expected maximum interval 365, got %d", got)
	}
}

func TestStepReviewRatings1To4AndMeanReversion(t *testing.T) {
	t.Parallel()

	params := DefaultParameters()
	t0 := time.Date(2026, 5, 1, 9, 0, 0, 0, time.UTC)
	base := NewCard("vocab:taberu", t0)

	c1, _ := StepReview(base, RatingAgain, t0, params)
	c2, _ := StepReview(base, RatingHard, t0, params)
	c3, _ := StepReview(base, RatingGood, t0, params)
	c4, _ := StepReview(base, RatingEasy, t0, params)

	if !(c1.Stability < c2.Stability && c2.Stability < c3.Stability && c3.Stability < c4.Stability) {
		t.Fatalf("initial stabilities not strictly increasing: %.4f, %.4f, %.4f, %.4f",
			c1.Stability, c2.Stability, c3.Stability, c4.Stability)
	}
	if !(c1.Difficulty > c2.Difficulty && c2.Difficulty > c3.Difficulty && c3.Difficulty > c4.Difficulty) {
		t.Fatalf("initial difficulties not strictly decreasing: %.4f, %.4f, %.4f, %.4f",
			c1.Difficulty, c2.Difficulty, c3.Difficulty, c4.Difficulty)
	}
	if c4.State != StateReview || c4.ScheduledDays < 15 {
		t.Fatalf("Easy rating on new card should graduate directly to Review (>=15d), got state=%v days=%d",
			c4.State, c4.ScheduledDays)
	}

	// Graduate Good card from Learning -> Review after 10 minutes
	c3Grad, _ := StepReview(c3, RatingGood, t0.Add(10*time.Minute), params)
	if c3Grad.State != StateReview || c3Grad.ScheduledDays < 1 {
		t.Fatalf("expected Learning + Good to graduate to Review, got state=%v days=%d",
			c3Grad.State, c3Grad.ScheduledDays)
	}

	// Review on due date -> stability grows; Lapse (Again) -> Relearning + lapses incremented
	dueTime := c3Grad.Due
	cReviewed, _ := StepReview(c3Grad, RatingGood, dueTime, params)
	if cReviewed.Stability <= c3Grad.Stability {
		t.Fatalf("expected recall stability %.4f > %.4f", cReviewed.Stability, c3Grad.Stability)
	}

	cLapsed, _ := StepReview(cReviewed, RatingAgain, cReviewed.Due, params)
	if cLapsed.State != StateRelearning || cLapsed.Lapses != 1 || cLapsed.Stability >= cReviewed.Stability {
		t.Fatalf("unexpected lapse transition: %+v (prev S=%.4f)", cLapsed, cReviewed.Stability)
	}

	// Verify anti-Ease-Hell: repeated Easy/Good reviews bring high Difficulty down cleanly
	d := 9.6
	for i := 0; i < 8; i++ {
		d = params.NextDifficulty(d, RatingEasy)
	}
	if d >= 8.5 || d < 1.0 {
		t.Fatalf("expected FSRS-5 linear damping + mean reversion to reduce difficulty from 9.6, got %.4f", d)
	}
}

func TestDeterministicReplayOutOfOrderLogs(t *testing.T) {
	t.Parallel()

	params := DefaultParameters()
	t0 := time.Date(2026, 6, 1, 8, 0, 0, 0, time.UTC)

	logsOrdered := []ReviewLog{
		{ID: "log-1", Rating: RatingGood, ReviewedAt: t0},
		{ID: "log-2", Rating: RatingGood, ReviewedAt: t0.Add(15 * time.Minute)},
		{ID: "log-3", Rating: RatingHard, ReviewedAt: t0.AddDate(0, 0, 4)},
		{ID: "log-4", Rating: RatingEasy, ReviewedAt: t0.AddDate(0, 0, 10)},
	}
	logsShuffled := []ReviewLog{
		logsOrdered[3],
		logsOrdered[1],
		logsOrdered[0],
		logsOrdered[2],
	}

	cA := ReplayReviews("kanji:青", logsOrdered, params)
	cB := ReplayReviews("kanji:青", logsShuffled, params)

	if math.Abs(cA.Stability-cB.Stability) > 1e-12 ||
		math.Abs(cA.Difficulty-cB.Difficulty) > 1e-12 ||
		!cA.Due.Equal(cB.Due) ||
		cA.Reps != cB.Reps {
		t.Fatalf("replay mismatch:\nordered=%+v\nshuffled=%+v", cA, cB)
	}
}

func TestTsFsrs471ExactVectorParity(t *testing.T) {
	t.Parallel()

	params := DefaultParameters()

	// 1. Overnight UTC boundary (23:00Z -> 08:00Z = 9 hours apart, 1 UTC calendar day -> elapsedDays == 1)
	// + Lapse due == +5m & post-lapse stability capped by S_prev / exp(w17*w18)
	tNight := time.Date(2026, 5, 1, 23, 0, 0, 0, time.UTC)
	tMorning := time.Date(2026, 5, 2, 8, 0, 0, 0, time.UTC)

	cNew := NewCard("vocab:overnight", tNight)
	cGrad, _ := StepReview(cNew, RatingEasy, tNight, params) // StateReview, S = 15.69105
	if cGrad.State != StateReview || math.Abs(cGrad.Stability-15.69105) > 1e-9 {
		t.Fatalf("unexpected Easy init state=%v S=%v", cGrad.State, cGrad.Stability)
	}

	cLapse, logLapse := StepReview(cGrad, RatingAgain, tMorning, params)
	if logLapse.ElapsedDays != 1 {
		t.Fatalf("expected UTC calendar elapsedDays=1 between 23:00Z and 08:00Z, got %v", logLapse.ElapsedDays)
	}
	wantLapseDue := tMorning.Add(5 * time.Minute)
	if !cLapse.Due.Equal(wantLapseDue) {
		t.Fatalf("expected lapse due at +5m (%v), got %v", wantLapseDue, cLapse.Due)
	}
	expectedCap := cGrad.Stability / math.Exp(params.Weights[17]*params.Weights[18])
	if cLapse.Stability > expectedCap+1e-12 {
		t.Fatalf("post-lapse stability %.6f exceeds ts-fsrs short-term cap %.6f", cLapse.Stability, expectedCap)
	}

	// Relearning + Good after 5m MUST NOT exceed pre-lapse stability!
	cRecovered, _ := StepReview(cLapse, RatingGood, wantLapseDue, params)
	if cRecovered.Stability > cGrad.Stability+1e-9 {
		t.Fatalf("paradox: stability after lapse+relearn (%.6f) exceeded pre-lapse stability (%.6f)",
			cRecovered.Stability, cGrad.Stability)
	}

	// 2. Same-day review in StateReview (elapsedDays == 0) must NOT inflate stability via ShortTermStability
	tSameDay := time.Date(2026, 5, 1, 23, 30, 0, 0, time.UTC)
	cSameDay, logSameDay := StepReview(cGrad, RatingGood, tSameDay, params)
	if logSameDay.ElapsedDays != 0 {
		t.Fatalf("expected same-day elapsedDays=0, got %v", logSameDay.ElapsedDays)
	}
	if math.Abs(cSameDay.Stability-cGrad.Stability) > 1e-9 {
		t.Fatalf("same-day StateReview inflated stability: got %.6f, want unchanged %.6f",
			cSameDay.Stability, cGrad.Stability)
	}

	// 3. Monotonic interval constraint Hard <= Good < Easy in StateReview even at low S (~1.2)
	lowSCard := Card{
		ID:         "vocab:low-s",
		State:      StateReview,
		Stability:  1.2,
		Difficulty: 6.5,
		LastReview: time.Date(2026, 5, 1, 10, 0, 0, 0, time.UTC),
		Due:        time.Date(2026, 5, 2, 10, 0, 0, 0, time.UTC),
	}
	revNow := time.Date(2026, 5, 2, 10, 0, 0, 0, time.UTC)
	ch, _ := StepReview(lowSCard, RatingHard, revNow, params)
	cg, _ := StepReview(lowSCard, RatingGood, revNow, params)
	ce, _ := StepReview(lowSCard, RatingEasy, revNow, params)
	if !(ch.ScheduledDays < cg.ScheduledDays && cg.ScheduledDays < ce.ScheduledDays) {
		t.Fatalf("expected strictly monotonic intervals Hard(%d) < Good(%d) < Easy(%d)",
			ch.ScheduledDays, cg.ScheduledDays, ce.ScheduledDays)
	}

	// 4. minInitStability = 0.1 floor
	custom := DefaultParameters()
	custom.Weights[0] = 0.02
	if got := custom.InitialStability(RatingAgain); math.Abs(got-0.1) > 1e-12 {
		t.Fatalf("expected minInitStability floor 0.1, got %v", got)
	}
}

func TestFsrs5LongTermOnlyScheduler(t *testing.T) {
	t.Parallel()

	params := DefaultParameters()
	params.EnableShortTerm = false
	t0 := time.Date(2026, 5, 1, 9, 0, 0, 0, time.UTC)
	base := NewCard("vocab:longterm", t0)

	// When EnableShortTerm == false, ALL 4 ratings from StateNew transition directly to StateReview
	for _, rating := range []Rating{RatingAgain, RatingHard, RatingGood, RatingEasy} {
		next, _ := StepReview(base, rating, t0, params)
		if next.State != StateReview {
			t.Fatalf("EnableShortTerm=false rating %d: got state=%v, want StateReview", rating, next.State)
		}
		if next.ScheduledDays < 1 {
			t.Fatalf("EnableShortTerm=false rating %d: expected ScheduledDays >= 1, got %d", rating, next.ScheduledDays)
		}
		wantDue := t0.UTC().Add(time.Duration(next.ScheduledDays) * 24 * time.Hour)
		if !next.Due.Equal(wantDue) {
			t.Fatalf("EnableShortTerm=false rating %d: due=%v, want %v", rating, next.Due, wantDue)
		}
	}

	// Lapse from StateReview with EnableShortTerm == false stays in StateReview with long-term interval >= 1d
	goodCard, _ := StepReview(base, RatingGood, t0, params)
	lapsed, _ := StepReview(goodCard, RatingAgain, goodCard.Due, params)
	if lapsed.State != StateReview || lapsed.Lapses != 1 || lapsed.ScheduledDays < 1 {
		t.Fatalf("EnableShortTerm=false lapse unexpected: %+v", lapsed)
	}
}
