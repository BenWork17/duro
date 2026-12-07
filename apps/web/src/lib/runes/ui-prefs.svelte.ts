import { browser } from '$app/environment';
import type { JlptLevel } from '$types/contracts';

export type KanjiGradingProfile = 'lenient' | 'strict';
export type FsrsRetentionPreset = 0.85 | 0.9 | 0.93;

interface StoredUIPrefs {
	furigana: boolean;
	hanViet: boolean;
	pitchAccent: boolean;
	quickLookup: boolean;
	sidebarCollapsed: boolean;
	targetJlpt: JlptLevel;
	ttsRate: number;
	ttsVoiceURI: string | null;
	fsrsRetention: FsrsRetentionPreset;
	gradingProfile: KanjiGradingProfile;
}

const STORAGE_KEY = 'duro:ui-prefs:v1';

/** Strip [漢字]{ふりがな} notation to plain Japanese surface text for crisp Web Speech TTS */
export function stripRubyForSpeech(input: string): string {
	return input.replace(/\[([^\]]+)\]\{[^}]*\}/g, '$1').trim();
}

class UIPrefsState {
	furigana = $state(true);
	hanViet = $state(true);
	pitchAccent = $state(true);
	quickLookup = $state(true);
	sidebarCollapsed = $state(false);
	targetJlpt = $state<JlptLevel>('N3');
	ttsRate = $state(1.0);
	ttsVoiceURI = $state<string | null>(null);
	fsrsRetention = $state<FsrsRetentionPreset>(0.9);
	gradingProfile = $state<KanjiGradingProfile>('lenient');
	mobileProfileDrawerOpen = $state(false);

	constructor() {
		if (browser) {
			this.#hydrateFromStorage();
		}
	}

	#hydrateFromStorage() {
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			if (!raw) {
				this.#syncRootDataset();
				return;
			}
			const parsed = JSON.parse(raw) as Partial<StoredUIPrefs>;
			if (typeof parsed.furigana === 'boolean') this.furigana = parsed.furigana;
			if (typeof parsed.hanViet === 'boolean') this.hanViet = parsed.hanViet;
			if (typeof parsed.pitchAccent === 'boolean') this.pitchAccent = parsed.pitchAccent;
			if (typeof parsed.quickLookup === 'boolean') this.quickLookup = parsed.quickLookup;
			if (typeof parsed.sidebarCollapsed === 'boolean') {
				this.sidebarCollapsed = parsed.sidebarCollapsed;
			}
			if (
				parsed.targetJlpt === 'N5' ||
				parsed.targetJlpt === 'N4' ||
				parsed.targetJlpt === 'N3' ||
				parsed.targetJlpt === 'N2' ||
				parsed.targetJlpt === 'N1'
			) {
				this.targetJlpt = parsed.targetJlpt;
			}
			if (typeof parsed.ttsRate === 'number' && Number.isFinite(parsed.ttsRate)) {
				this.ttsRate = Math.min(1.5, Math.max(0.6, parsed.ttsRate));
			}
			if (typeof parsed.ttsVoiceURI === 'string' || parsed.ttsVoiceURI === null) {
				this.ttsVoiceURI = parsed.ttsVoiceURI ?? null;
			}
			if (
				parsed.fsrsRetention === 0.85 ||
				parsed.fsrsRetention === 0.9 ||
				parsed.fsrsRetention === 0.93
			) {
				this.fsrsRetention = parsed.fsrsRetention;
			}
			if (parsed.gradingProfile === 'lenient' || parsed.gradingProfile === 'strict') {
				this.gradingProfile = parsed.gradingProfile;
			}
			this.#syncRootDataset();
		} catch {
			// Ignore storage errors in strict incognito modes
		}
	}

	#syncRootDataset() {
		if (!browser) return;
		const root = document.documentElement;
		root.dataset.furigana = this.furigana ? 'on' : 'off';
		root.dataset.hanviet = this.hanViet ? 'on' : 'off';
		root.dataset.rail = this.sidebarCollapsed ? 'collapsed' : 'expanded';
	}

	#persist() {
		if (!browser) return;
		this.#syncRootDataset();
		try {
			const payload: StoredUIPrefs = {
				furigana: this.furigana,
				hanViet: this.hanViet,
				pitchAccent: this.pitchAccent,
				quickLookup: this.quickLookup,
				sidebarCollapsed: this.sidebarCollapsed,
				targetJlpt: this.targetJlpt,
				ttsRate: this.ttsRate,
				ttsVoiceURI: this.ttsVoiceURI,
				fsrsRetention: this.fsrsRetention,
				gradingProfile: this.gradingProfile
			};
			localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
		} catch {
			// Ignore quota/privacy storage blocks
		}
	}

	/** 0ms Global Furigana Toggle — flips html[data-furigana] without re-rendering Japanese lists */
	toggleFurigana = () => {
		this.furigana = !this.furigana;
		this.#persist();
	};

	setFurigana = (enabled: boolean) => {
		this.furigana = enabled;
		this.#persist();
	};

	toggleHanViet = () => {
		this.hanViet = !this.hanViet;
		this.#persist();
	};

	setHanViet = (enabled: boolean) => {
		this.hanViet = enabled;
		this.#persist();
	};

	togglePitchAccent = () => {
		this.pitchAccent = !this.pitchAccent;
		this.#persist();
	};

	setPitchAccent = (enabled: boolean) => {
		this.pitchAccent = enabled;
		this.#persist();
	};

	toggleQuickLookup = () => {
		this.quickLookup = !this.quickLookup;
		this.#persist();
	};

	setQuickLookup = (enabled: boolean) => {
		this.quickLookup = enabled;
		this.#persist();
	};

	toggleSidebar = () => {
		this.sidebarCollapsed = !this.sidebarCollapsed;
		this.#persist();
	};

	setSidebarCollapsed = (collapsed: boolean) => {
		this.sidebarCollapsed = collapsed;
		this.#persist();
	};

	setTargetJlpt = (level: JlptLevel) => {
		this.targetJlpt = level;
		this.#persist();
	};

	setTtsRate = (rate: number) => {
		this.ttsRate = Math.round(Math.min(1.5, Math.max(0.6, rate)) * 100) / 100;
		this.#persist();
	};

	setTtsVoiceURI = (voiceURI: string | null) => {
		this.ttsVoiceURI = voiceURI;
		this.#persist();
	};

	setFsrsRetention = (retention: FsrsRetentionPreset) => {
		this.fsrsRetention = retention;
		this.#persist();
	};

	setGradingProfile = (profile: KanjiGradingProfile) => {
		this.gradingProfile = profile;
		this.#persist();
	};

	/** Speak Japanese text clearly via Web Speech API (ja-JP) */
	speakJapanese = (rawText: string, customRate?: number) => {
		if (!browser || !('speechSynthesis' in window)) return;
		const plain = stripRubyForSpeech(rawText);
		if (!plain) return;

		window.speechSynthesis.cancel();
		const utter = new SpeechSynthesisUtterance(plain);
		utter.lang = 'ja-JP';
		utter.rate = customRate ?? this.ttsRate;

		const voices = window.speechSynthesis.getVoices();
		const matched =
			(this.ttsVoiceURI && voices.find((v) => v.voiceURI === this.ttsVoiceURI)) ||
			voices.find((v) => v.lang === 'ja-JP' || v.lang.toLowerCase().startsWith('ja'));
		if (matched) {
			utter.voice = matched;
		}
		window.speechSynthesis.speak(utter);
	};
}

export const uiPrefs = new UIPrefsState();

export function speakJapanese(text: string, rate?: number): void {
	uiPrefs.speakJapanese(text, rate);
}
