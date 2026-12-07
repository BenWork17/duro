package ai

import (
	"strings"
	"unicode/utf8"

	"github.com/BenWork17/duro/apps/api/internal/nlp"
)

// RubyStreamSanitizer incrementally buffers incomplete [漢字]{ふりがな} tokens across
// streaming chunks, converts any Katakana inside {reading} to Hiragana, and enforces
// verified dictionary readings for multi-Kanji compounds.
type RubyStreamSanitizer struct {
	verified map[string]string
	pending  strings.Builder
}

// NewRubyStreamSanitizer creates a streaming Furigana sanitizer backed by verified dictionary facts.
func NewRubyStreamSanitizer(verifiedReadings map[string]string) *RubyStreamSanitizer {
	return &RubyStreamSanitizer{
		verified: verifiedReadings,
	}
}

// PushChunk processes a streaming delta and returns the safe, sanitized prefix ready to emit.
func (s *RubyStreamSanitizer) PushChunk(chunk string) string {
	if chunk == "" {
		return ""
	}
	s.pending.WriteString(chunk)
	buf := s.pending.String()
	s.pending.Reset()

	safe, rest := sanitizeRubyStreaming(buf, s.verified, false)
	if rest != "" {
		s.pending.WriteString(rest)
	}
	return safe
}

// FlushTail finalizes and flushes any buffered trailing bytes at end-of-stream.
func (s *RubyStreamSanitizer) FlushTail() string {
	if s.pending.Len() == 0 {
		return ""
	}
	buf := s.pending.String()
	s.pending.Reset()
	safe, _ := sanitizeRubyStreaming(buf, s.verified, true)
	return safe
}

// SanitizeRubyString performs one-shot Furigana sanitization on complete strings.
func SanitizeRubyString(text string, verifiedReadings map[string]string) string {
	safe, _ := sanitizeRubyStreaming(text, verifiedReadings, true)
	return safe
}

func sanitizeRubyStreaming(input string, verified map[string]string, eof bool) (safeOut string, remainder string) {
	var out strings.Builder
	out.Grow(len(input))

	i := 0
	n := len(input)
	for i < n {
		openBracket := strings.IndexByte(input[i:], '[')
		if openBracket < 0 {
			out.WriteString(input[i:])
			return out.String(), ""
		}
		openPos := i + openBracket
		out.WriteString(input[i:openPos])

		// Guard against runaway non-ruby brackets (e.g. markdown lists or long notes > 48 bytes)
		tail := input[openPos:]
		closeBracket := strings.IndexByte(tail, ']')
		if closeBracket < 0 {
			if !eof && len(tail) <= 48 && !strings.ContainsAny(tail, "\r\n") {
				return out.String(), tail
			}
			out.WriteByte('[')
			i = openPos + 1
			continue
		}

		// Avoid nested '[' before ']': emit first '[' literally and re-scan from inner '['
		if inner := strings.IndexByte(tail[1:closeBracket], '['); inner >= 0 {
			out.WriteString(tail[:1+inner])
			i = openPos + 1 + inner
			continue
		}
		// Multiline bracketed text cannot be a ruby base
		if strings.ContainsAny(tail[1:closeBracket], "\r\n") {
			out.WriteString(tail[:closeBracket+1])
			i = openPos + closeBracket + 1
			continue
		}

		afterClose := openPos + closeBracket + 1
		if afterClose >= n {
			if !eof {
				return out.String(), tail
			}
			out.WriteString(tail)
			return out.String(), ""
		}

		if input[afterClose] != '{' {
			// Regular bracketed text like [Chủ ngữ], not [漢字]{ふりがな}
			out.WriteString(input[openPos:afterClose])
			i = afterClose
			continue
		}

		braceTail := input[afterClose:]
		closeBrace := strings.IndexByte(braceTail, '}')
		if closeBrace < 0 {
			if !eof && len(braceTail) <= 64 && !strings.ContainsAny(braceTail, "\r\n") {
				return out.String(), tail
			}
			// Malformed unclosed '{': emit '[base]{' literally and continue scanning remaining text!
			out.WriteString(input[openPos : afterClose+1])
			i = afterClose + 1
			continue
		}
		if strings.ContainsAny(braceTail[1:closeBrace], "\r\n{[}") {
			out.WriteString(input[openPos : afterClose+1])
			i = afterClose + 1
			continue
		}

		baseText := tail[1:closeBracket]
		rawReading := braceTail[1:closeBrace]
		out.WriteString(cleanSingleRubySpan(baseText, rawReading, verified))
		i = afterClose + closeBrace + 1
	}

	return out.String(), ""
}

func cleanSingleRubySpan(baseText, rawReading string, verified map[string]string) string {
	base := strings.TrimSpace(baseText)
	readingHira := nlp.KatakanaToHiragana(strings.TrimSpace(rawReading))

	if base == "" {
		return ""
	}
	// Strip redundant ruby over pure Kana (e.g. [です]{です} -> です)
	if !nlp.ContainsKanji(base) {
		return base
	}

	// Enforce verified dictionary reading for compounds (>= 2 runes) or missing reading
	if len(verified) > 0 {
		if vRead, ok := verified[base]; ok && vRead != "" {
			if readingHira == "" || utf8.RuneCountInString(base) >= 2 {
				readingHira = vRead
			}
		}
	}

	if readingHira == "" {
		return base
	}

	// Re-align okurigana so [食べる]{たべる} automatically tightens to [食]{た}べる!
	_, aligned := nlp.AlignOkuriganaRuby(base, readingHira)
	return aligned
}
