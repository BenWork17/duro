import { browser } from '$app/environment';
import { liveQuery } from 'dexie';
import {
	duroDb,
	hasIndexedDb,
	updateUserSettings,
	type UserUnifiedSettings
} from '$db/duro-db';
import { stripRubyToPlain } from '$japanese/ruby-parser';
import { cancelJapaneseSpeech, speakJapaneseText } from '$japanese/tts';
import type { JlptLevel } from '$types/contracts';

export type KanjiGradingProfile = 'lenient' | 'strict';
export type FsrsRetentionPreset = 0.85 | 0.9 | 0.93;
export type WorkspaceMode = 'simple' | 'full';
export type LearningGoal = 'lookup' | 'daily_study' | 'jlpt_exam';

interface StoredUIPrefs {
	furigana: boolean;
	hanViet: boolean;
	pitchAccent: boolean;
	quickLookup: boolean;
	sakuraEnabled: boolean;
	sidebarCollapsed: boolean;
	workspaceMode: WorkspaceMode;
	learningGoal: LearningGoal | null;
	onboardingDismissed: boolean;
	targetJlpt: JlptLevel;
	ttsRate: number;
	ttsVoiceURI: string | null;
	fsrsRetention: FsrsRetentionPreset;
	gradingProfile: KanjiGradingProfile;
}

const STORAGE_KEY = 'duro:ui-prefs:v1';

function isValidJlptLevel(val: unknown): val is JlptLevel {
	return val === 'N5' || val === 'N4' || val === 'N3' || val === 'N2' || val === 'N1';
}

function isValidRetentionPreset(val: unknown): val is FsrsRetentionPreset {
	return val === 0.85 || val === 0.9 || val === 0.93;
}

function isValidWorkspaceMode(val: unknown): val is WorkspaceMode {
	return val === 'simple' || val === 'full';
}

function isValidLearningGoal(val: unknown): val is LearningGoal {
	return val === 'lookup' || val === 'daily_study' || val === 'jlpt_exam';
}

/** Strip [漢字]{ふりがな} & Markdown notation to plain Japanese surface text for crisp Web Speech TTS */
export function stripRubyForSpeech(input: string): string {
	return stripRubyToPlain(input).trim();
}

class UIPrefsState {
	furigana = $state(true);
	hanViet = $state(true);
	pitchAccent = $state(true);
	quickLookup = $state(true);
	sakuraEnabled = $state<boolean>(true);
	sidebarCollapsed = $state(false);
	workspaceMode = $state<WorkspaceMode>('simple');
	learningGoal = $state<LearningGoal | null>(null);
	onboardingDismissed = $state<boolean>(false);
	targetJlpt = $state<JlptLevel>('N3');
	ttsRate = $state(1.0);
	ttsVoiceURI = $state<string | null>(null);
	fsrsRetention = $state<FsrsRetentionPreset>(0.9);
	gradingProfile = $state<KanjiGradingProfile>('lenient');
	mobileProfileDrawerOpen = $state(false);

	get isFullMode(): boolean {
		return this.workspaceMode === 'full';
	}

	#dirtyTargetJlpt = false;
	#dirtyFsrsRetention = false;
	#pendingDexieWrites = 0;
	#dexieSub: { unsubscribe(): void } | null = null;
	#initialSyncPromise: Promise<void> | null = null;

	constructor() {
		if (browser) {
			this.#hydrateFromStorage();
			void this.syncWithDexie();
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
			if (typeof parsed.sakuraEnabled === 'boolean') {
				this.sakuraEnabled = parsed.sakuraEnabled;
			}
			if (typeof parsed.sidebarCollapsed === 'boolean') {
				this.sidebarCollapsed = parsed.sidebarCollapsed;
			}
			if (isValidWorkspaceMode(parsed.workspaceMode)) {
				this.workspaceMode = parsed.workspaceMode;
			}
			if (parsed.learningGoal === null || isValidLearningGoal(parsed.learningGoal)) {
				this.learningGoal = parsed.learningGoal;
			}
			if (typeof parsed.onboardingDismissed === 'boolean') {
				this.onboardingDismissed = parsed.onboardingDismissed;
			}
			if (isValidJlptLevel(parsed.targetJlpt)) {
				this.targetJlpt = parsed.targetJlpt;
			}
			if (typeof parsed.ttsRate === 'number' && Number.isFinite(parsed.ttsRate)) {
				this.ttsRate = Math.min(1.5, Math.max(0.6, parsed.ttsRate));
			}
			if (typeof parsed.ttsVoiceURI === 'string' || parsed.ttsVoiceURI === null) {
				this.ttsVoiceURI = parsed.ttsVoiceURI ?? null;
			}
			if (isValidRetentionPreset(parsed.fsrsRetention)) {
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

	/**
	 * Passive boot hydration from Dexie `duroDb.userSettings` + liveQuery subscription.
	 * Intentionally does NOT write back to Dexie during boot so it never clobbers an
	 * authenticated user's synced settings before `authStore.init()` finishes.
	 */
	syncWithDexie = async (): Promise<void> => {
		if (!browser || !hasIndexedDb()) return;
		if (this.#initialSyncPromise) return this.#initialSyncPromise;

		this.#initialSyncPromise = (async () => {
			try {
				const existingRow = await duroDb.userSettings.get('default');
				if (existingRow) {
					let changed = false;
					if (
						!this.#dirtyTargetJlpt &&
						isValidJlptLevel(existingRow.targetJlptLevel) &&
						existingRow.targetJlptLevel !== this.targetJlpt
					) {
						this.targetJlpt = existingRow.targetJlptLevel;
						changed = true;
					}
					if (
						!this.#dirtyFsrsRetention &&
						isValidRetentionPreset(existingRow.desiredRetention) &&
						existingRow.desiredRetention !== this.fsrsRetention
					) {
						this.fsrsRetention = existingRow.desiredRetention;
						changed = true;
					}
					if (changed) {
						this.#persist();
					}
				}

				this.#attachDexieLiveWatcher();
			} catch {
				// Ignore IndexedDB unavailable in restricted mode
			}
		})();

		return this.#initialSyncPromise;
	};

	#attachDexieLiveWatcher() {
		if (!browser || !hasIndexedDb() || this.#dexieSub) return;
		try {
			this.#dexieSub = liveQuery(() => duroDb.userSettings.get('default')).subscribe({
				next: (row) => {
					if (!row || this.#pendingDexieWrites > 0) return;
					let changed = false;
					if (isValidJlptLevel(row.targetJlptLevel) && row.targetJlptLevel !== this.targetJlpt) {
						this.targetJlpt = row.targetJlptLevel;
						changed = true;
					}
					if (
						isValidRetentionPreset(row.desiredRetention) &&
						row.desiredRetention !== this.fsrsRetention
					) {
						this.fsrsRetention = row.desiredRetention;
						changed = true;
					}
					if (changed) {
						this.#persist();
					}
				},
				error: () => {
					// Ignore Dexie liveQuery closed/unavailable errors
				}
			});
		} catch {
			// Ignore environments without IndexedDB liveQuery support
		}
	}

	dispose = (): void => {
		if (this.#dexieSub) {
			this.#dexieSub.unsubscribe();
			this.#dexieSub = null;
		}
	};

	async #writeDexieSettings(patch: Partial<UserUnifiedSettings>): Promise<void> {
		if (!browser || !hasIndexedDb()) return;
		this.#pendingDexieWrites += 1;
		try {
			await updateUserSettings(patch);
		} catch {
			// Ignore IndexedDB write errors in restricted mode
		} finally {
			this.#pendingDexieWrites = Math.max(0, this.#pendingDexieWrites - 1);
		}
	}

	#syncRootDataset() {
		if (!browser) return;
		const root = document.documentElement;
		root.dataset.furigana = this.furigana ? 'on' : 'off';
		root.dataset.hanviet = this.hanViet ? 'on' : 'off';
		root.dataset.sakura = this.sakuraEnabled ? 'on' : 'off';
		root.dataset.rail = this.sidebarCollapsed ? 'collapsed' : 'expanded';
		root.dataset.workspaceMode = this.workspaceMode;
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
				sakuraEnabled: this.sakuraEnabled,
				sidebarCollapsed: this.sidebarCollapsed,
				workspaceMode: this.workspaceMode,
				learningGoal: this.learningGoal,
				onboardingDismissed: this.onboardingDismissed,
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

	setSakuraEnabled = (enabled: boolean): void => {
		this.sakuraEnabled = enabled;
		this.#persist();
	};

	toggleSakura = (): void => {
		this.sakuraEnabled = !this.sakuraEnabled;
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

	setWorkspaceMode = (mode: WorkspaceMode) => {
		this.workspaceMode = mode;
		this.#persist();
	};

	toggleWorkspaceMode = () => {
		this.workspaceMode = this.workspaceMode === 'full' ? 'simple' : 'full';
		this.#persist();
	};

	setLearningGoal = (goal: LearningGoal | null) => {
		this.learningGoal = goal;
		this.#persist();
	};

	completeQuickOnboarding = (opts: { jlpt: JlptLevel; goal: LearningGoal }) => {
		this.#dirtyTargetJlpt = true;
		this.targetJlpt = opts.jlpt;
		this.learningGoal = opts.goal;
		this.onboardingDismissed = true;
		this.#persist();
		void this.#writeDexieSettings({ targetJlptLevel: opts.jlpt });
	};

	dismissQuickOnboarding = () => {
		this.onboardingDismissed = true;
		this.#persist();
	};

	reopenQuickOnboarding = () => {
		this.onboardingDismissed = false;
		this.#persist();
	};

	setTargetJlpt = (level: JlptLevel) => {
		this.#dirtyTargetJlpt = true;
		this.targetJlpt = level;
		this.#persist();
		void this.#writeDexieSettings({ targetJlptLevel: level });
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
		this.#dirtyFsrsRetention = true;
		this.fsrsRetention = retention;
		this.#persist();
		void this.#writeDexieSettings({ desiredRetention: retention });
	};

	setGradingProfile = (profile: KanjiGradingProfile) => {
		this.gradingProfile = profile;
		this.#persist();
	};

	/** Speak Japanese text clearly via centralized V8-GC-safe Web Speech utility (`$japanese/tts`) */
	speakJapanese = (rawText: string, customRate?: number): boolean => {
		return speakJapaneseText(rawText, {
			rate: customRate ?? this.ttsRate,
			voiceURI: this.ttsVoiceURI
		});
	};

	cancelSpeech = (): void => {
		cancelJapaneseSpeech();
	};
}

export const uiPrefs = new UIPrefsState();

if (import.meta.hot) {
	import.meta.hot.dispose(() => {
		uiPrefs.dispose();
	});
}

export function speakJapanese(text: string, rate?: number): void {
	uiPrefs.speakJapanese(text, rate);
}
