import { browser } from '$app/environment';
import { stripRubyToPlain } from './ruby-parser';

export interface SpeakJapaneseOptions {
	rate?: number;
	pitch?: number;
	volume?: number;
	voiceURI?: string | null;
	onStart?: () => void;
	onEnd?: () => void;
	onError?: () => void;
	onBoundary?: (event: SpeechSynthesisEvent) => void;
}

/**
 * Module-scoped reference to the currently playing utterance so V8 / WebKit GC
 * never collects `SpeechSynthesisUtterance` mid-sentence on long paragraphs.
 */
let activeUtterance: SpeechSynthesisUtterance | null = null;
let cachedJapaneseVoices: SpeechSynthesisVoice[] = [];
let preferredJapaneseVoice: SpeechSynthesisVoice | null = null;
let voicesListenerAttached = false;
let voicesChangedHandler: (() => void) | null = null;

function isJapaneseVoice(v: SpeechSynthesisVoice): boolean {
	const lang = (v.lang || '').toLowerCase();
	return lang === 'ja-jp' || lang === 'ja_jp' || lang.startsWith('ja');
}

function selectPreferredVoice(jaVoices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
	if (jaVoices.length === 0) return null;
	return (
		jaVoices.find((v) => /Google 日本語|Kyoko|Otoya|Nanami|Haruka|O-Ren|Hattori/i.test(v.name)) ??
		jaVoices.find((v) => v.lang === 'ja-JP') ??
		jaVoices[0] ??
		null
	);
}

function refreshJapaneseVoicesCache(): SpeechSynthesisVoice[] {
	if (!isJapaneseTtsSupported()) return [];
	try {
		const allVoices = window.speechSynthesis.getVoices();
		if (allVoices.length > 0) {
			cachedJapaneseVoices = allVoices.filter(isJapaneseVoice);
			preferredJapaneseVoice = selectPreferredVoice(cachedJapaneseVoices);
		}
	} catch {
		// Ignore restricted WebView voice enumeration errors
	}
	return cachedJapaneseVoices;
}

export function isJapaneseTtsSupported(): boolean {
	return (
		browser &&
		typeof window !== 'undefined' &&
		'speechSynthesis' in window &&
		typeof SpeechSynthesisUtterance !== 'undefined'
	);
}

/**
 * Returns available `ja-JP` voices and lazily attaches a `voiceschanged` listener
 * so Chromium / Android WebView asynchronous IPC voice lists populate automatically.
 */
export function getJapaneseVoices(): SpeechSynthesisVoice[] {
	if (!isJapaneseTtsSupported()) return [];

	if (!voicesListenerAttached) {
		voicesListenerAttached = true;
		voicesChangedHandler = () => {
			refreshJapaneseVoicesCache();
		};
		try {
			window.speechSynthesis.addEventListener?.('voiceschanged', voicesChangedHandler);
		} catch {
			// Fallback for older engines lacking EventTarget on speechSynthesis
			if ('onvoiceschanged' in window.speechSynthesis) {
				window.speechSynthesis.onvoiceschanged = voicesChangedHandler;
			}
		}
	}

	return refreshJapaneseVoicesCache();
}

export function disposeJapaneseTtsListeners(): void {
	if (!voicesListenerAttached || !isJapaneseTtsSupported()) return;
	try {
		if (voicesChangedHandler) {
			window.speechSynthesis.removeEventListener?.('voiceschanged', voicesChangedHandler);
			if (window.speechSynthesis.onvoiceschanged === voicesChangedHandler) {
				window.speechSynthesis.onvoiceschanged = null;
			}
		}
	} catch {
		// Ignore cleanup errors
	}
	voicesListenerAttached = false;
	voicesChangedHandler = null;
}

if (import.meta.hot) {
	import.meta.hot.dispose(() => {
		disposeJapaneseTtsListeners();
	});
}

export function initJapaneseVoices(): SpeechSynthesisVoice | null {
	getJapaneseVoices();
	return preferredJapaneseVoice;
}

export function pickBestJapaneseVoice(voiceURI?: string | null): SpeechSynthesisVoice | null {
	const jaVoices = getJapaneseVoices();
	if (voiceURI) {
		const exactJa = jaVoices.find((v) => v.voiceURI === voiceURI);
		if (exactJa) return exactJa;
		try {
			const exactAny = window.speechSynthesis
				.getVoices()
				.find((v) => v.voiceURI === voiceURI);
			if (exactAny) return exactAny;
		} catch {
			// Ignore getVoices error
		}
	}
	return preferredJapaneseVoice;
}

/**
 * Safely cancels ongoing Japanese speech only when `speaking || pending` is active,
 * detaching handlers from the superseded utterance to prevent stale `onerror` callbacks.
 */
export function cancelJapaneseSpeech(): void {
	if (activeUtterance) {
		activeUtterance.onstart = null;
		activeUtterance.onend = null;
		activeUtterance.onerror = null;
		activeUtterance.onboundary = null;
		activeUtterance = null;
	}
	if (!isJapaneseTtsSupported()) return;
	try {
		if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
			window.speechSynthesis.cancel();
		}
	} catch {
		// Ignore browser speechSynthesis cancel quirks
	}
}

/**
 * Strips `[漢字]{ふりがな}` & Markdown symbols via `stripRubyToPlain` and speaks clean
 * Japanese text with `ja-JP` voice caching and V8 GC utterance pinning.
 */
export function speakJapaneseText(
	rawOrRubyText: string,
	options?: SpeakJapaneseOptions
): boolean {
	if (!isJapaneseTtsSupported()) {
		options?.onError?.();
		return false;
	}

	const plain = stripRubyToPlain(rawOrRubyText).trim();
	if (!plain) {
		return false;
	}

	const selectedVoice = pickBestJapaneseVoice(options?.voiceURI);
	cancelJapaneseSpeech();

	try {
		const utter = new SpeechSynthesisUtterance(plain);
		utter.lang = 'ja-JP';
		const rawRate = options?.rate ?? 1.0;
		utter.rate = Number.isFinite(rawRate) ? Math.min(2.0, Math.max(0.5, rawRate)) : 1.0;
		if (typeof options?.pitch === 'number' && Number.isFinite(options.pitch)) {
			utter.pitch = Math.min(2.0, Math.max(0.1, options.pitch));
		}
		if (typeof options?.volume === 'number' && Number.isFinite(options.volume)) {
			utter.volume = Math.min(1.0, Math.max(0, options.volume));
		}
		if (selectedVoice) {
			utter.voice = selectedVoice;
		}

		activeUtterance = utter;

		if (options?.onStart) {
			utter.onstart = () => {
				if (activeUtterance === utter) {
					options.onStart?.();
				}
			};
		}

		if (options?.onBoundary) {
			utter.onboundary = (ev) => {
				if (activeUtterance === utter) {
					options.onBoundary?.(ev);
				}
			};
		}

		utter.onend = () => {
			if (activeUtterance === utter) {
				activeUtterance = null;
				options?.onEnd?.();
			}
		};

		utter.onerror = (ev) => {
			if (activeUtterance === utter) {
				activeUtterance = null;
				if (ev?.error === 'canceled' || ev?.error === 'interrupted') {
					return;
				}
				options?.onError?.();
			}
		};

		window.speechSynthesis.speak(utter);
		return true;
	} catch {
		activeUtterance = null;
		options?.onError?.();
		return false;
	}
}
