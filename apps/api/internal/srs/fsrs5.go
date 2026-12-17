// Package srs implements the deterministic FSRS-5 19-weight spaced repetition
// kernel matching ts-fsrs (v4.7+) on the Svelte 5 client within 1e-9 precision.
package srs

import (
	"math"
	"sort"
	"time"
)

// FSRS-5 forgetting curve constants:
// R(t, S) = (1 + (19/81) * (t / S))^(-0.5), so R(S, S) = (100/81)^(-0.5) = 0.9.
const (
	FSRS5Factor = 19.0 / 81.0
	FSRS5Decay  = -0.5

	minInitStability = 0.1
	minStability     = 0.01
	maxStability     = 36500.0
	minDifficulty    = 1.0
	maxDifficulty    = 10.0
)

// DefaultWeights holds the canonical 19 weights of FSRS-5 (matching ts-fsrs).
var DefaultWeights = [19]float64{
	0.40255,  // w0: initial stability for Again
	1.18385,  // w1: initial stability for Hard
	3.173,    // w2: initial stability for Good
	15.69105, // w3: initial stability for Easy
	7.1949,   // w4: initial difficulty base
	0.5345,   // w5: initial difficulty rating exponent
	1.4604,   // w6: difficulty delta factor
	0.0046,   // w7: difficulty mean reversion weight toward D0(Easy)
	1.54575,  // w8: recall stability growth exponent
	0.1192,   // w9: recall stability saturation power
	1.01925,  // w10: recall retrievability bonus factor
	1.9395,   // w11: post-lapse stability base
	0.11,     // w12: post-lapse difficulty power
	0.29605,  // w13: post-lapse stability power
	2.2698,   // w14: post-lapse retrievability factor
	0.2315,   // w15: Hard recall stability penalty
	2.9898,   // w16: Easy recall stability bonus
	0.51655,  // w17: short-term / same-day stability factor
	0.6621,   // w18: short-term / same-day rating offset
}

// CardState represents the lifecycle state of an FSRS-5 card.
type CardState int

const (
	StateNew        CardState = 0
	StateLearning   CardState = 1
	StateReview     CardState = 2
	StateRelearning CardState = 3
)

// Rating represents the user or telemetry grade in [1..4].
type Rating int

const (
	RatingAgain Rating = 1
	RatingHard  Rating = 2
	RatingGood  Rating = 3
	RatingEasy  Rating = 4
)

// Parameters configures the FSRS-5 scheduler.
type Parameters struct {
	Weights          [19]float64
	RequestRetention float64
	MaximumInterval  int
	EnableShortTerm  bool
}

// DefaultParameters returns standard FSRS-5 parameters aligned with Duro's
// Svelte 5 client (request_retention = 0.90, maximum_interval = 365, short-term enabled).
func DefaultParameters() Parameters {
	return Parameters{
		Weights:          DefaultWeights,
		RequestRetention: 0.90,
		MaximumInterval:  365,
		EnableShortTerm:  true,
	}
}

func (p Parameters) normalized() Parameters {
	out := p
	if out.RequestRetention <= 0 || out.RequestRetention >= 1 {
		out.RequestRetention = 0.90
	}
	if out.MaximumInterval <= 0 {
		out.MaximumInterval = 365
	}
	allZero := true
	for _, w := range out.Weights {
		if w != 0 {
			allZero = false
			break
		}
	}
	if allZero {
		out.Weights = DefaultWeights
	}
	return out
}

// Card holds the DSR (Difficulty-Stability-Retrievability) state of a study item.
type Card struct {
	ID            string    `json:"id,omitempty"`
	Due           time.Time `json:"due"`
	Stability     float64   `json:"stability"`
	Difficulty    float64   `json:"difficulty"`
	ElapsedDays   float64   `json:"elapsedDays"`
	ScheduledDays int       `json:"scheduledDays"`
	Reps          int       `json:"reps"`
	Lapses        int       `json:"lapses"`
	State         CardState `json:"state"`
	LastReview    time.Time `json:"lastReview"`
}

// ReviewLog records an immutable review event for multi-device FSRS-5 replay.
type ReviewLog struct {
	ID            string    `json:"id,omitempty"`
	CardID        string    `json:"cardId,omitempty"`
	Rating        Rating    `json:"rating"`
	State         CardState `json:"state"`
	ElapsedDays   float64   `json:"elapsedDays"`
	ScheduledDays int       `json:"scheduledDays"`
	ReviewedAt    time.Time `json:"reviewedAt"`
}

// NewCard creates a fresh unseen FSRS-5 card due at now.
func NewCard(id string, now time.Time) Card {
	return Card{
		ID:    id,
		Due:   now,
		State: StateNew,
	}
}

// Retrievability computes the FSRS-5 power-law forgetting curve:
//
//	R(t, S) = (1 + (19/81) * (t / S))^(-0.5)
func Retrievability(elapsedDays, stability float64) float64 {
	if stability <= 0 {
		return 0
	}
	if elapsedDays <= 0 {
		return 1.0
	}
	return math.Pow(1.0+FSRS5Factor*(elapsedDays/stability), FSRS5Decay)
}

// NextIntervalFloat solves R(I, S) = requestRetention for continuous days I:
//
//	I(S, r) = (S / (19/81)) * (r^(-2) - 1)
func NextIntervalFloat(stability, requestRetention float64) float64 {
	if stability <= 0 {
		return 0
	}
	if requestRetention <= 0 || requestRetention >= 1 {
		requestRetention = 0.90
	}
	return (stability / FSRS5Factor) * (math.Pow(requestRetention, 1.0/FSRS5Decay) - 1.0)
}

// NextInterval computes the bounded integer review interval in days [1, maxInterval].
func NextInterval(stability, requestRetention float64, maxInterval int) int {
	if maxInterval <= 0 {
		maxInterval = 365
	}
	raw := NextIntervalFloat(stability, requestRetention)
	ivl := int(math.Round(raw))
	if ivl < 1 {
		ivl = 1
	}
	if ivl > maxInterval {
		ivl = maxInterval
	}
	return ivl
}

// InitialStability returns S_0(G) = clamp(w[G-1], 0.1, 36500) for G in 1..4 (matching ts-fsrs@4.7.1 init_stability).
func (p Parameters) InitialStability(r Rating) float64 {
	w := p.normalized().Weights
	idx := clampRatingIndex(r)
	return math.Min(math.Max(w[idx], minInitStability), maxStability)
}

// InitialDifficulty returns FSRS-5 D_0(G) = clamp(w[4] - exp(w[5]*(G-1)) + 1, 1, 10).
func (p Parameters) InitialDifficulty(r Rating) float64 {
	w := p.normalized().Weights
	g := float64(clampRating(r))
	d := w[4] - math.Exp(w[5]*(g-1.0)) + 1.0
	return clampDifficulty(d)
}

// ShortTermStability computes FSRS-5 same-day / learning stability update:
//
//	S'(S, G) = S * exp(w[17] * (G - 3 + w[18]))
func (p Parameters) ShortTermStability(s float64, r Rating) float64 {
	w := p.normalized().Weights
	g := float64(clampRating(r))
	next := s * math.Exp(w[17]*(g-3.0+w[18]))
	return clampStability(next)
}

// NextDifficulty updates D using FSRS-5 linear damping and mean reversion toward D_0(Easy):
//
//	deltaD = -w[6] * (G - 3)
//	D'     = D + deltaD * (10 - D) / 9
//	D''    = w[7] * D_0(4) + (1 - w[7]) * D'
func (p Parameters) NextDifficulty(d float64, r Rating) float64 {
	norm := p.normalized()
	w := norm.Weights
	g := float64(clampRating(r))
	deltaD := -w[6] * (g - 3.0)
	damped := d + deltaD*((10.0-d)/9.0)
	d0Easy := norm.InitialDifficulty(RatingEasy)
	reverted := w[7]*d0Easy + (1.0-w[7])*damped
	return clampDifficulty(reverted)
}

// NextRecallStability updates S after a successful review (Hard/Good/Easy):
//
//	S'_r(D, S, R, G) = S * (1 + exp(w[8]) * (11 - D) * S^(-w[9]) * (exp(w[10]*(1 - R)) - 1) * hardPenalty * easyBonus)
func (p Parameters) NextRecallStability(d, s, retrievability float64, r Rating) float64 {
	w := p.normalized().Weights
	hardPenalty := 1.0
	if r == RatingHard {
		hardPenalty = w[15]
	}
	easyBonus := 1.0
	if r == RatingEasy {
		easyBonus = w[16]
	}
	inc := math.Exp(w[8]) *
		(11.0 - d) *
		math.Pow(math.Max(s, minStability), -w[9]) *
		(math.Exp(w[10]*(1.0-retrievability)) - 1.0) *
		hardPenalty *
		easyBonus
	return clampStability(s * (1.0 + inc))
}

// NextForgetStability updates S after a lapse (Again), applying ts-fsrs@4.7.1 short-term cap
// S / exp(w[17]*w[18]) when EnableShortTerm is enabled so relearning cannot exceed pre-lapse stability.
func (p Parameters) NextForgetStability(d, s, retrievability float64) float64 {
	norm := p.normalized()
	w := norm.Weights
	sf := w[11] *
		math.Pow(clampDifficulty(d), -w[12]) *
		(math.Pow(math.Max(s, minStability)+1.0, w[13]) - 1.0) *
		math.Exp(w[14]*(1.0-retrievability))
	capS := s
	if norm.EnableShortTerm {
		capS = s / math.Exp(w[17]*w[18])
	}
	return clampStability(math.Min(sf, math.Max(capS, minStability)))
}

// StepReview executes one deterministic FSRS-5 review transition for rating 1..4.
func StepReview(card Card, rating Rating, now time.Time, params Parameters) (Card, ReviewLog) {
	p := params.normalized()
	r := clampRating(rating)
	prevState := card.State

	var elapsedDays float64
	if prevState != StateNew && !card.LastReview.IsZero() && now.After(card.LastReview) {
		// Follow ts-fsrs@4.7.1 dateDiffInDays across 00:00 UTC calendar day boundaries.
		lastUTC := card.LastReview.UTC()
		nowUTC := now.UTC()
		lastMidnight := time.Date(lastUTC.Year(), lastUTC.Month(), lastUTC.Day(), 0, 0, 0, 0, time.UTC)
		nowMidnight := time.Date(nowUTC.Year(), nowUTC.Month(), nowUTC.Day(), 0, 0, 0, 0, time.UTC)
		elapsedDays = math.Max(0, math.Round(nowMidnight.Sub(lastMidnight).Hours()/24.0))
	}

	next := card
	next.ElapsedDays = elapsedDays
	next.LastReview = now
	next.Reps++

	switch prevState {
	case StateNew:
		next.Stability = p.InitialStability(r)
		next.Difficulty = p.InitialDifficulty(r)

		if !p.EnableShortTerm {
			// ts-fsrs long-term scheduler: all 4 ratings graduate directly to StateReview.
			goodIvl := NextInterval(p.InitialStability(RatingGood), p.RequestRetention, p.MaximumInterval)
			hardIvl := min(NextInterval(p.InitialStability(RatingHard), p.RequestRetention, p.MaximumInterval), goodIvl)
			easyIvl := NextInterval(p.InitialStability(RatingEasy), p.RequestRetention, p.MaximumInterval)
			if easyIvl <= goodIvl && goodIvl < p.MaximumInterval {
				easyIvl = goodIvl + 1
			}
			var ivl int
			switch r {
			case RatingAgain:
				ivl = NextInterval(next.Stability, p.RequestRetention, p.MaximumInterval)
			case RatingHard:
				ivl = hardIvl
			case RatingGood:
				ivl = goodIvl
			case RatingEasy:
				ivl = easyIvl
			}
			next.State = StateReview
			next.ScheduledDays = ivl
			next.Due = now.UTC().Add(time.Duration(ivl) * 24 * time.Hour)
		} else {
			switch r {
			case RatingAgain:
				next.State = StateLearning
				next.ScheduledDays = 0
				next.Due = now.UTC().Add(1 * time.Minute)
			case RatingHard:
				next.State = StateLearning
				next.ScheduledDays = 0
				next.Due = now.UTC().Add(5 * time.Minute)
			case RatingGood:
				next.State = StateLearning
				next.ScheduledDays = 0
				next.Due = now.UTC().Add(10 * time.Minute)
			case RatingEasy:
				ivl := NextInterval(next.Stability, p.RequestRetention, p.MaximumInterval)
				next.State = StateReview
				next.ScheduledDays = ivl
				next.Due = now.UTC().Add(time.Duration(ivl) * 24 * time.Hour)
			}
		}

	case StateLearning, StateRelearning:
		next.Difficulty = p.NextDifficulty(card.Difficulty, r)
		if p.EnableShortTerm {
			next.Stability = p.ShortTermStability(card.Stability, r)
			switch r {
			case RatingAgain:
				next.ScheduledDays = 0
				next.Due = now.UTC().Add(5 * time.Minute)
			case RatingHard:
				next.ScheduledDays = 0
				next.Due = now.UTC().Add(10 * time.Minute)
			case RatingGood, RatingEasy:
				ivl := NextInterval(next.Stability, p.RequestRetention, p.MaximumInterval)
				if r == RatingEasy {
					goodIvl := NextInterval(p.ShortTermStability(card.Stability, RatingGood), p.RequestRetention, p.MaximumInterval)
					if ivl <= goodIvl && goodIvl < p.MaximumInterval {
						ivl = goodIvl + 1
					}
				}
				next.State = StateReview
				next.ScheduledDays = ivl
				next.Due = now.UTC().Add(time.Duration(ivl) * 24 * time.Hour)
			}
		} else {
			// Long-term scheduler: never invoke ShortTermStability; transition straight to StateReview.
			ret := Retrievability(elapsedDays, card.Stability)
			sGood := card.Stability
			if elapsedDays > 0 {
				sGood = p.NextRecallStability(card.Difficulty, card.Stability, ret, RatingGood)
			}
			if r == RatingAgain {
				if elapsedDays > 0 {
					next.Stability = p.NextForgetStability(card.Difficulty, card.Stability, ret)
				}
				ivl := NextInterval(next.Stability, p.RequestRetention, p.MaximumInterval)
				next.State = StateReview
				next.ScheduledDays = ivl
				next.Due = now.UTC().Add(time.Duration(ivl) * 24 * time.Hour)
			} else {
				if elapsedDays > 0 {
					next.Stability = p.NextRecallStability(card.Difficulty, card.Stability, ret, r)
				}
				ivl := NextInterval(next.Stability, p.RequestRetention, p.MaximumInterval)
				if r == RatingEasy {
					goodIvl := NextInterval(sGood, p.RequestRetention, p.MaximumInterval)
					if ivl <= goodIvl && goodIvl < p.MaximumInterval {
						ivl = goodIvl + 1
					}
				}
				next.State = StateReview
				next.ScheduledDays = ivl
				next.Due = now.UTC().Add(time.Duration(ivl) * 24 * time.Hour)
			}
		}

	case StateReview:
		next.Difficulty = p.NextDifficulty(card.Difficulty, r)
		ret := Retrievability(elapsedDays, card.Stability)
		if r == RatingAgain {
			next.Stability = p.NextForgetStability(card.Difficulty, card.Stability, ret)
			next.Lapses++
			if p.EnableShortTerm {
				next.State = StateRelearning
				next.ScheduledDays = 0
				next.Due = now.UTC().Add(5 * time.Minute)
			} else {
				ivl := NextInterval(next.Stability, p.RequestRetention, p.MaximumInterval)
				next.State = StateReview
				next.ScheduledDays = ivl
				next.Due = now.UTC().Add(time.Duration(ivl) * 24 * time.Hour)
			}
		} else {
			sHard := p.NextRecallStability(card.Difficulty, card.Stability, ret, RatingHard)
			sGood := p.NextRecallStability(card.Difficulty, card.Stability, ret, RatingGood)
			sEasy := p.NextRecallStability(card.Difficulty, card.Stability, ret, RatingEasy)

			hardIvl := NextInterval(sHard, p.RequestRetention, p.MaximumInterval)
			goodIvl := NextInterval(sGood, p.RequestRetention, p.MaximumInterval)
			hardIvl = min(hardIvl, goodIvl)
			goodIvl = min(max(goodIvl, hardIvl+1), p.MaximumInterval)
			easyIvl := min(max(NextInterval(sEasy, p.RequestRetention, p.MaximumInterval), goodIvl+1), p.MaximumInterval)

			var ivl int
			switch r {
			case RatingHard:
				next.Stability = sHard
				ivl = hardIvl
			case RatingGood:
				next.Stability = sGood
				ivl = goodIvl
			case RatingEasy:
				next.Stability = sEasy
				ivl = easyIvl
			}
			next.State = StateReview
			next.ScheduledDays = ivl
			next.Due = now.UTC().Add(time.Duration(ivl) * 24 * time.Hour)
		}
	}

	logEntry := ReviewLog{
		CardID:        card.ID,
		Rating:        r,
		State:         prevState,
		ElapsedDays:   elapsedDays,
		ScheduledDays: next.ScheduledDays,
		ReviewedAt:    now,
	}
	return next, logEntry
}

// ReplayReviews deterministically reconstructs a Card from an unordered slice
// of immutable ReviewLog events sorted by (ReviewedAt ASC, ID ASC).
func ReplayReviews(cardID string, logs []ReviewLog, params Parameters) Card {
	if len(logs) == 0 {
		return NewCard(cardID, time.Time{})
	}
	sorted := make([]ReviewLog, len(logs))
	copy(sorted, logs)
	sort.Slice(sorted, func(i, j int) bool {
		if !sorted[i].ReviewedAt.Equal(sorted[j].ReviewedAt) {
			return sorted[i].ReviewedAt.Before(sorted[j].ReviewedAt)
		}
		return sorted[i].ID < sorted[j].ID
	})

	card := NewCard(cardID, sorted[0].ReviewedAt)
	for _, lg := range sorted {
		card, _ = StepReview(card, lg.Rating, lg.ReviewedAt, params)
	}
	return card
}

func clampRating(r Rating) Rating {
	if r < RatingAgain {
		return RatingAgain
	}
	if r > RatingEasy {
		return RatingEasy
	}
	return r
}

func clampRatingIndex(r Rating) int {
	return int(clampRating(r)) - 1
}

func clampDifficulty(d float64) float64 {
	if d < minDifficulty {
		return minDifficulty
	}
	if d > maxDifficulty {
		return maxDifficulty
	}
	return d
}

func clampStability(s float64) float64 {
	if s < minStability {
		return minStability
	}
	if s > maxStability {
		return maxStability
	}
	return s
}
