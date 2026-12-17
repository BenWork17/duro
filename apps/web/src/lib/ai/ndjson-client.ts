import { env } from '$env/dynamic/public';
import {
	getApiAuthToken,
	getApiDeviceId,
	notifyApiConfigVersion
} from '$api/client';
import { entitlements } from '$runes/entitlements.svelte';
import type {
	AIChatRequest,
	AIExplainRequest,
	AIGrammarFix,
	AIRegisterVariant,
	AIStreamEvent,
	AISuggestedReply,
	FeatureKey,
	ProblemDetail
} from '$types/contracts';
import { FALLBACK_SRS_TARGETS, KAIWA_SCENARIOS } from './scenarios';

const MAX_NDJSON_LINE_BYTES = 1024 * 1024; // 1 MiB safety cap per NDJSON line

function resolveAiEndpoint(path: '/api/v1/ai/explain' | '/api/v1/ai/chat'): string {
	const rawBase = (env.PUBLIC_API_BASE_URL ?? '').trim().replace(/\/$/, '');
	if (!rawBase) return path;
	return `${rawBase}${path}`;
}

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
	if (signal?.aborted) return true;
	return err instanceof Error && err.name === 'AbortError';
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) {
			reject(new DOMException('Aborted', 'AbortError'));
			return;
		}
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		function onAbort() {
			clearTimeout(timer);
			reject(new DOMException('Aborted', 'AbortError'));
		}
		signal?.addEventListener('abort', onAbort, { once: true });
	});
}

async function consumeNdjsonResponse(
	res: Response,
	onEvent: (event: AIStreamEvent) => void,
	signal?: AbortSignal
): Promise<{ emittedAny: boolean }> {
	if (!res.body) {
		throw new Error('Empty ReadableStream body');
	}

	const headerCacheHit = res.headers.get('x-cache-hit') === 'true';
	let emittedAny = false;

	const reader = res.body.getReader();
	const decoder = new TextDecoder('utf-8');
	let buffer = '';

	const emitParsedLine = (rawLine: string) => {
		let cleaned = rawLine.trim();
		if (!cleaned) return;
		if (cleaned.startsWith('data:')) {
			cleaned = cleaned.slice(5).trim();
		}
		if (!cleaned || cleaned === '[DONE]') return;

		let parsed: AIStreamEvent;
		try {
			parsed = JSON.parse(cleaned) as AIStreamEvent;
		} catch {
			return;
		}
		if (!emittedAny && headerCacheHit && parsed.cacheHit === undefined) {
			parsed.cacheHit = true;
		}
		emittedAny = true;
		onEvent(parsed);
	};

	try {
		while (true) {
			if (signal?.aborted) {
				await reader.cancel().catch(() => {});
				return { emittedAny };
			}
			const { value, done } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });

			if (buffer.includes('\n')) {
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';
				for (const line of lines) {
					if (line.length > MAX_NDJSON_LINE_BYTES) {
						throw new Error('Luồng phản hồi AI vượt quá kích thước dòng cho phép (1 MiB).');
					}
					emitParsedLine(line);
				}
			}

			if (buffer.length > MAX_NDJSON_LINE_BYTES) {
				throw new Error('Luồng phản hồi AI vượt quá kích thước dòng cho phép (1 MiB).');
			}
		}

		buffer += decoder.decode();
		if (buffer.trim()) {
			if (buffer.length > MAX_NDJSON_LINE_BYTES) {
				throw new Error('Luồng phản hồi AI vượt quá kích thước dòng cho phép (1 MiB).');
			}
			emitParsedLine(buffer);
		}
		return { emittedAny };
	} catch (err) {
		await reader.cancel().catch(() => {});
		if (err && typeof err === 'object') {
			Object.assign(err, { emittedAny });
		}
		throw err;
	} finally {
		reader.releaseLock();
	}
}

function inferFeatureFromBillingCode(code: string | undefined): {
	feature?: FeatureKey;
	requiredTier: 'pro' | 'ultra';
} {
	const c = (code ?? '').toUpperCase();
	if (c.includes('BYOK')) {
		return { feature: 'byokAi', requiredTier: 'ultra' };
	}
	if (c.includes('SCENARIO')) {
		return { feature: 'aiAllScenarios', requiredTier: 'pro' };
	}
	if (c.includes('REGISTER')) {
		return { feature: 'aiRegisterUnlimited', requiredTier: 'pro' };
	}
	if (c.includes('RECALL')) {
		return { feature: 'aiSrsRecallUnlimited', requiredTier: 'pro' };
	}
	return { requiredTier: 'pro' };
}

async function postNdjsonWithRetry(
	path: '/api/v1/ai/explain' | '/api/v1/ai/chat',
	payload: unknown,
	onEvent: (event: AIStreamEvent) => void,
	signal?: AbortSignal
): Promise<'ok' | 'fallback'> {
	const primaryUrl = resolveAiEndpoint(path);
	const urlsToTry = primaryUrl !== path ? [primaryUrl, path] : [path];

	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		Accept: 'application/x-ndjson'
	};
	const authToken = getApiAuthToken();
	if (authToken) {
		headers.Authorization = `Bearer ${authToken}`;
	}
	const deviceId = getApiDeviceId();
	if (deviceId) {
		headers['X-Duro-Device-ID'] = deviceId;
	}
	const byokKey = entitlements.activeByokHeaderKey;
	if (byokKey) {
		headers['X-Duro-Byok-Key'] = byokKey;
	}

	for (const url of urlsToTry) {
		try {
			const res = await fetch(url, {
				method: 'POST',
				credentials: 'include',
				headers,
				body: JSON.stringify(payload),
				signal
			});

			const cfgVer = res.headers.get('X-Duro-Config-Version');
			if (cfgVer) notifyApiConfigVersion(cfgVer);
			const aiRem = res.headers.get('X-Duro-AI-Remaining');
			if (aiRem !== null) entitlements.notifyAiRemaining(aiRem);

			if (res.ok && res.body) {
				await consumeNdjsonResponse(res, onEvent, signal);
				return 'ok';
			}

			// Gateway / proxy down (502/503/504/404 when Go server is offline in standalone UI run)
			if (res.status === 502 || res.status === 503 || res.status === 504 || res.status === 404) {
				await res.body?.cancel().catch(() => {});
				continue;
			}

			// Structured RFC 9457 Problem Details from Duro Go API (402 billing, 429 quota, 413, 400)
			const contentType = res.headers.get('content-type') ?? '';
			if (contentType.includes('json')) {
				const problem = (await res.json()) as Partial<ProblemDetail>;
				if (res.status === 402) {
					const inferred = inferFeatureFromBillingCode(problem.code);
					entitlements.openUpgradeModal({
						feature: inferred.feature,
						requiredTier: inferred.requiredTier,
						titleVi: problem.title || 'Nâng cấp gói Duro Pro / Ultra',
						descVi:
							problem.detailVi ||
							'Bạn đã chạm giới hạn AI của gói hiện tại. Nâng cấp để tiếp tục học cùng AI Sensei.'
					});
				}
				onEvent({
					type: 'error',
					errorCode: problem.code ?? `HTTP_${res.status}`,
					detailVi:
						problem.detailVi ??
						problem.title ??
						`Yêu cầu AI tạm thời bị từ chối (HTTP ${res.status}).`
				});
				return 'ok';
			}

			// Non-JSON 403/405 indicates a static host / forward proxy without the Go API attached -> fall back to client tutor
			if (res.status === 403 || res.status === 405) {
				await res.body?.cancel().catch(() => {});
				continue;
			}

			if (res.status >= 400 && res.status < 500) {
				await res.body?.cancel().catch(() => {});
				if (res.status === 402) {
					entitlements.openUpgradeModal({
						requiredTier: 'pro',
						titleVi: 'Nâng cấp gói Duro Pro / Ultra',
						descVi: 'Tính năng AI này yêu cầu gói Pro hoặc Ultra.'
					});
				}
				onEvent({
					type: 'error',
					errorCode: `HTTP_${res.status}`,
					detailVi: `Yêu cầu AI không hợp lệ hoặc vượt giới hạn (HTTP ${res.status}).`
				});
				return 'ok';
			}
		} catch (err) {
			if (isAbortError(err, signal)) {
				return 'ok';
			}
			if (
				err &&
				typeof err === 'object' &&
				'emittedAny' in err &&
				(err as { emittedAny?: boolean }).emittedAny === true
			) {
				onEvent({
					type: 'error',
					errorCode: 'STREAM_INTERRUPTED',
					detailVi: 'Kết nối luồng AI bị gián đoạn giữa chừng. Bạn hãy thử gửi lại nhé.'
				});
				return 'ok';
			}
			// Connection refused / offline before any chunk was emitted -> try next candidate or local tutor fallback
		}
	}

	return 'fallback';
}

const RUBY_TOKEN_RE = /\[[^\]\n]+\]\{[^}\n]+\}/g;

function splitSafeStreamingChunks(fullText: string, targetChars = 18): string[] {
	if (!fullText) return [];
	const atomicPieces: string[] = [];
	let lastIndex = 0;

	for (const match of fullText.matchAll(RUBY_TOKEN_RE)) {
		const idx = match.index ?? 0;
		if (idx > lastIndex) {
			atomicPieces.push(...Array.from(fullText.slice(lastIndex, idx)));
		}
		atomicPieces.push(match[0]);
		lastIndex = idx + match[0].length;
	}
	if (lastIndex < fullText.length) {
		atomicPieces.push(...Array.from(fullText.slice(lastIndex)));
	}

	const chunks: string[] = [];
	let current = '';
	let currentLen = 0;
	for (const piece of atomicPieces) {
		const pieceLen = piece.startsWith('[') ? 4 : 1;
		if (current && currentLen + pieceLen > targetChars) {
			chunks.push(current);
			current = piece;
			currentLen = pieceLen;
		} else {
			current += piece;
			currentLen += pieceLen;
		}
	}
	if (current) {
		chunks.push(current);
	}
	return chunks;
}

async function streamTextChunks(
	fullText: string,
	onEvent: (event: AIStreamEvent) => void,
	signal?: AbortSignal
): Promise<void> {
	// Split cleanly outside `[漢字]{ふりがな}` tokens and Unicode code points to showcase smooth streaming
	const chunks = splitSafeStreamingChunks(fullText, 18);
	for (const chunk of chunks) {
		await sleepAbortable(12, signal);
		onEvent({
			type: 'reply_delta',
			backendMode: 'local_demo',
			deltaText: chunk
		});
	}
}

function analyzeJapaneseSentenceLocally(sentenceRaw: string): {
	grammarFix: AIGrammarFix;
	naturalnessScore: number;
	registerVariants: AIRegisterVariant[];
	explanationRuby: string;
	translationVi: string;
} {
	const s = sentenceRaw.trim() || 'あなたは何を食べたいですか？';

	if (s.includes('面白いでした')) {
		const fixed = s.replace('面白いでした', '[面白]{おもしろ}かったです');
		return {
			grammarFix: {
				hasError: true,
				correctedRubyText: fixed.replace('昨日', '[昨日]{きのう}').replace('映画', '[映画]{えいが}'),
				shortReasonVi:
					'Tính từ đuôi -i (イ形容詞) khi chia quá khứ lịch sự phải bỏ い + かったです (面白かったです), không cộng trực tiếp でした.'
			},
			naturalnessScore: 58,
			registerVariants: [
				{
					register: 'tameguchi',
					labelVi: 'Thân mật (Tameguchi)',
					japaneseRubyText: '[昨日]{きのう}の[映画]{えいが}、めっちゃ[面白]{おもしろ}かったよ！',
					nuanceNoteVi: 'Dùng với bạn thân; lược bỏ は và thêm めっちゃ / よ nghe tự nhiên như người bản xứ.'
				},
				{
					register: 'teineigo',
					labelVi: 'Lịch sự chuẩn (Teineigo)',
					japaneseRubyText: '[昨日]{きのう}の[映画]{えいが}はとても[面白]{おもしろ}かったです。',
					nuanceNoteVi: 'Chuẩn mực trong giao tiếp hằng ngày với đồng nghiệp, giáo viên.'
				},
				{
					register: 'keigo',
					labelVi: 'Trang trọng / Công sở (Keigo)',
					japaneseRubyText: '[昨日]{きのう}[拝見]{はいけん}した[映画]{えいが}は[大変]{たいへん}[興味深]{きょうみぶか}かったです。',
					nuanceNoteVi: 'Khi trò chuyện lịch thiệp với cấp trên/khách hàng (dùng 大変興味深い thay cho とても面白い).'
				}
			],
			explanationRuby:
				'Lỗi kinh điển của người Việt mới học N5–N4: ghép thẳng `でした` sau tính từ đuôi `-i`.\n- Sai: `[面白]{おもしろ}いでした`\n- Đúng: `[面白]{おもしろ}かったです` (quá khứ khẳng định) và `[面白]{おもしろ}くなかったです` (quá khứ phủ định).',
			translationVi: 'Bộ phim hôm qua rất thú vị.'
		};
	}

	if (s.includes('を相談')) {
		const fixed = s.replace('を相談', 'に[相談]{そうだん}');
		return {
			grammarFix: {
				hasError: true,
				correctedRubyText: fixed
					.replace('将来', '[将来]{しょうらい}')
					.replace('先生', '[先生]{せんせい}'),
				shortReasonVi:
					'Đối tượng mà bạn hỏi ý kiến/bàn bạc với động từ 相談する bắt buộc đi với trợ từ に (hoặc と), không dùng を.'
			},
			naturalnessScore: 62,
			registerVariants: [
				{
					register: 'tameguchi',
					labelVi: 'Thân mật (Tameguchi)',
					japaneseRubyText: '[将来]{しょうらい}のこと、[先生]{せんせい}に[相談]{そうだん}したいんだよね。',
					nuanceNoteVi: 'Thêm 〜んだよね giúp chia sẻ tâm sự nhẹ nhàng với bạn bè.'
				},
				{
					register: 'teineigo',
					labelVi: 'Lịch sự chuẩn (Teineigo)',
					japaneseRubyText: '[将来]{しょうらい}のことについて、[先生]{せんせい}に[相談]{そうだん}したいです。',
					nuanceNoteVi: 'Câu lịch sự đúng ngữ pháp trợ từ に.'
				},
				{
					register: 'keigo',
					labelVi: 'Kính ngữ xin gặp thầy/sếp (Keigo)',
					japaneseRubyText: '[将来]{しょうらい}の[進路]{しんろ}につきまして、[先生]{せんせい}にご[相談]{そうだん}させていただけますでしょうか。',
					nuanceNoteVi: 'Khiêm nhường ngữ ご相談させていただく + câu hỏi xin phép rất ghi điểm khi gửi email cho giáo sư/sếp Nhật.'
				}
			],
			explanationRuby:
				'Người Việt thường dịch "bàn bạc với thầy" hoặc "tư vấn thầy" nên hay đặt nhầm `を`. Trong tiếng Nhật:\n- `[人]{ひと}に[相談]{そうだん}する`: Hỏi ý kiến ai đó (1 chiều nhờ tư vấn).\n- `[内容]{ないよう}を[相談]{そうだん}する`: `を` chỉ dùng cho NỘI DUNG đem ra bàn!',
			translationVi: 'Tôi muốn xin ý kiến thầy/cô về chuyện tương lai.'
		};
	}

	if (s.includes('あなた')) {
		return {
			grammarFix: {
				hasError: false,
				correctedRubyText: '[何]{なに}が[食]{た}べたいですか？',
				shortReasonVi:
					'Câu đúng ngữ pháp cơ bản nhưng lạm dụng đại từ あなた nghe xa cách (văn dịch từ tiếng Việt). Người Nhật thường lược bỏ hoặc gọi Tên + さん.'
			},
			naturalnessScore: 66,
			registerVariants: [
				{
					register: 'tameguchi',
					labelVi: 'Thân mật (Tameguchi)',
					japaneseRubyText: '[何]{なに}[食]{た}べたい？',
					nuanceNoteVi: 'Tự nhiên 100% giữa bạn bè: bỏ あなた và lược luôn trợ từ を/が.'
				},
				{
					register: 'teineigo',
					labelVi: 'Lịch sự chuẩn (Teineigo)',
					japaneseRubyText: '[田中]{たなか}さんは[何]{なに}を[食]{た}べたいですか？',
					nuanceNoteVi: 'Thay あなた bằng tên đối phương + さん; tránh hỏi 〜たいですか trực tiếp với cấp trên.'
				},
				{
					register: 'keigo',
					labelVi: 'Kính ngữ Công sở / Khách hàng (Keigo)',
					japaneseRubyText: '[何]{なに}を[召]{め}し[上]{あ}がりますか？ / [何]{なに}になさいますか？',
					nuanceNoteVi: 'Tôn kính ngữ chuẩn (召し上がる / なさる) khi mời sếp hoặc khách hàng chọn món.'
				}
			],
			explanationRuby:
				'Điểm tự nhiên `66/100` (Hơi cứng — *Translationese*):\n1. Hạn chế tối đa `あなた` khi đã biết mặt/tên người nghe.\n2. Mẫu `〜たいですか？` KHÔNG dùng để hỏi cấp trên/khách hàng (hãy nâng lên `[何]{なに}になさいますか？`).',
			translationVi: 'Bạn / Anh chị muốn ăn món gì ạ?'
		};
	}

	if (s.includes('見てもらえますか') || s.includes('見てください')) {
		return {
			grammarFix: {
				hasError: false,
				correctedRubyText: '[恐]{おそ}れ[入]{い}りますが、こちらの[資料]{しりょう}をご[確認]{かくにん}いただけますでしょうか。',
				shortReasonVi:
					'Ngữ pháp đúng nhưng 見てもらえますか chỉ hợp nói với đồng nghiệp thân; gửi sếp/khách hàng cần nâng lên ご確認いただけますでしょうか.'
			},
			naturalnessScore: 76,
			registerVariants: [
				{
					register: 'tameguchi',
					labelVi: 'Thân mật (Tameguchi)',
					japaneseRubyText: 'ごめん、この[資料]{しりょう}ちょっと[見]{み}てくれる？',
					nuanceNoteVi: 'Nhờ đồng nghiệp ngang cấp thân thiết xem nhanh giúp.'
				},
				{
					register: 'teineigo',
					labelVi: 'Lịch sự chuẩn (Teineigo)',
					japaneseRubyText: 'すみません、この[資料]{しりょう}を[見]{み}てもらえますか？',
					nuanceNoteVi: 'Lịch sự vừa phải trong nội bộ team.'
				},
				{
					register: 'keigo',
					labelVi: 'Kính ngữ Công sở & Khách hàng (Business Keigo)',
					japaneseRubyText: 'お[忙]{いそが}しいところ[恐]{おそ}れ[入]{い}りますが、こちらの[資料]{しりょう}をご[確認]{かくにん}いただけますでしょうか。',
					nuanceNoteVi: 'Chuẩn Email/Slack công ty Nhật: rào đón クッション言葉 + ご確認いただく dạng câu hỏi mềm.'
				}
			],
			explanationRuby:
				'Trong môi trường công sở Nhật (IT/BrSE), thay vì dùng `すみません` + `[見]{み}てもらえますか`, hãy ghép câu đệm `[恐]{おそ}れ[入]{い}りますが` và đổi động từ `[見]{み}る` sang danh động từ Hán Nhật `ご[確認]{かくにん}いただく`.',
			translationVi: 'Xin lỗi làm phiền lúc anh/chị bận rộn, anh/chị có thể kiểm tra giúp tài liệu này được không ạ?'
		};
	}

	const isKeigo = /いたします|いただけます|ございます|申します|存じます/.test(s);
	const isPolite = /ます|です|でしょうか/.test(s);
	const basePlain = s.replace(/ですか[？?]?$/, '？').replace(/ます。?$/, 'る。').replace(/です。?$/, 'だよ。');

	return {
		grammarFix: {
			hasError: false,
			correctedRubyText: s,
			shortReasonVi: 'Cấu trúc ngữ pháp và trật tự mệnh đề SOV ổn định, không phát hiện lỗi chia thể hay trợ từ nghiêm trọng.'
		},
		naturalnessScore: isKeigo ? 92 : isPolite ? 85 : 80,
		registerVariants: [
			{
				register: 'tameguchi',
				labelVi: 'Thân mật (Tameguchi)',
				japaneseRubyText: basePlain,
				nuanceNoteVi: 'Rút gọn đuôi lịch sự về thể thông thường (普通形) dùng với bạn bè thân.'
			},
			{
				register: 'teineigo',
				labelVi: 'Lịch sự chuẩn (Teineigo)',
				japaneseRubyText: isPolite ? s : `${s.replace(/[。！!]+$/, '')}です。`,
				nuanceNoteVi: 'Thanh ghi lịch sự tiêu chuẩn (です・ます) an toàn cho giao tiếp xã giao.'
			},
			{
				register: 'keigo',
				labelVi: 'Kính ngữ Công sở (Business Keigo)',
				japaneseRubyText: isKeigo ? s : `[恐]{おそ}れ[入]{い}りますが、${s}`,
				nuanceNoteVi: 'Bổ sung cụm rào đón 恐れ入りますが và giữ tông trang trọng nơi công sở.'
			}
		],
		explanationRuby: `Câu của bạn đang ở thanh ghi **${isKeigo ? 'Kính ngữ (敬語)' : isPolite ? 'Lịch sự (丁寧語)' : 'Thân mật (タメ口)'}**.\n- Lưu ý giữ đồng nhất đuôi câu xuyên suốt đoạn văn để tránh lỗi lệch pha văn phong (*Register Mismatch*).`,
		translationVi: `Phân tích câu: "${s}"`
	};
}

function buildLocalMicroTutorReply(req: AIExplainRequest): {
	replyRuby: string;
	followUpChips: string[];
} {
	const target = req.targetText.trim() || '勉強';
	const tType = req.targetType ?? 'vocab';
	const chip = req.promptChipId ?? '';

	if (tType === 'kanji') {
		const ch = Array.from(target)[0] ?? '強';
		return {
			replyRuby:
				`### Chiết tự & Quy tắc Hán Việt cho chữ **${ch}**\n` +
				`1. **Móc neo Triết tự:** Tách chữ **${ch}** theo từng bộ thủ thành phần để nhớ hình ảnh logic thay vì chép vẹt từng nét rời.\n` +
				`2. **Quy tắc Hán Việt → Âm On:** Các chữ có âm Hán Việt kết thúc bằng **-NG / -NH** (như *CƯỜNG, TRƯỜNG, THANH, TINH*) khi chuyển sang Âm On hầu hết mang **trường âm う hoặc い** (VD: \`[強]{きょう}\`, \`[長]{ちょう}\`, \`[青]{せい}\`, \`[精]{せい}\`). Âm đuôi **-M / -N** chuyển 100% về **ん** (\`[心]{しん}\`, \`[安]{あん}\`).\n` +
				`3. **Từ ghép trọng tâm JLPT:** Hãy bấm nút **Mở Vở Tập Chép** bên dưới để khóa trí nhớ vận động qua 5–10 ô Genkouyoushi!`,
			followUpChips: [
				'Các chữ Kanji dễ nhìn nhầm với chữ này',
				'Đặt câu ví dụ với từ ghép thông dụng nhất',
				'Mẹo phân biệt âm On và âm Kun'
			]
		};
	}

	if (tType === 'grammar') {
		return {
			replyRuby:
				`### Giải phẫu Mẫu Ngữ pháp **${target}**\n` +
				`- **Bản chất cốt lõi:** Luôn kiểm tra **vế sau** có chứa ý chí, mệnh lệnh (\`〜てください\`, \`〜ましょう\`, \`〜たい\`) hay không — đây là bẫy số 1 trong đề thi JLPT N4–N2!\n` +
				`- **Đối chiếu nhanh:**\n` +
				`  • \`〜と\`: Quy luật tự nhiên/máy móc 100% → **CẤM** dùng mệnh lệnh ở vế sau.\n` +
				`  • \`〜たら\`: Giả định 1 lần cụ thể sau khi vế 1 hoàn tất → **ĐƯỢC PHÉP** dùng \`〜てください\`.\n` +
				`  • \`〜なら\`: Đón thông tin đối phương vừa nói để khuyên nhủ (\`[日本]{にほん}へ[行]{い}くなら...\`).\n` +
				`- **Ví dụ chuẩn:** [駅]{えき}に[着]{つ}いたら、[すぐ]{すぐ}[連絡]{れんらく}してください。(Khi tới ga hãy liên lạc ngay nhé).`,
			followUpChips: [
				'Cho thêm 2 cặp câu Đúng vs Sai',
				'Dùng mẫu này với cấp trên có lịch sự không?',
				'Tạo 1 câu trắc nghiệm JLPT thử thách tôi'
			]
		};
	}

	if (tType === 'sentence') {
		return {
			replyRuby:
				`### Mổ xẻ Cấu trúc Mệnh đề SOV\n` +
				`Câu gốc: 「${target}」\n\n` +
				`1. **Bước 1 — Chốt Vị ngữ chính ở CUỐI câu:** Trong tiếng Nhật (SOV), động từ/tính từ nằm ở cuối cùng quyết định toàn bộ thì (quá khứ/hiện tại) và thái độ (khẳng định/phủ định/phỏng đoán).\n` +
				`2. **Bước 2 — Khoanh vùng Chủ ngữ (\`は / が\`):** Cụm đứng trước \`は\` nêu chủ đề lớn; cụm đi với \`が\` thường là chủ thể của mệnh đề phụ định ngữ.\n` +
				`3. **Bước 3 — Dịch ngược cụm Định ngữ bổ nghĩa Danh từ:** Mọi mệnh đề động từ đứng ngay trước danh từ đều dịch là *"...(danh từ) mà..."*.\n` +
				`- **Mẹo đọc nhanh Dokkai:** Đọc Chủ đề \`〜は\` → Nhảy xuống đọc Vị ngữ cuối câu → Rồi mới lắp phần bổ nghĩa ở giữa!`,
			followUpChips: [
				'Giải thích chi tiết từng trợ từ trong câu',
				'Viết lại câu này ở cấp độ N5 dễ hiểu hơn',
				'Tách các từ vựng N3–N2 quan trọng trong câu'
			]
		};
	}

	if (tType === 'jlpt_question') {
		return {
			replyRuby:
				`### Giải thích Bẫy Đáp án Đề thi JLPT\n` +
				`Ngữ cảnh câu hỏi: 「${target}」\n\n` +
				`- **Vì sao phương án nhiễu dễ gây bẫy?** Đề JLPT thường đưa vào 1 đáp án có **nghĩa tiếng Việt giống hệt** đáp án đúng nhưng sai ở 1 trong 3 chốt chặn:\n` +
				`  1. **Sai công thức kết nối** (\`V-る\` vs \`V-た\` vs \`Danh từ + の\`).\n` +
				`  2. **Sai sắc thái Tích cực / Tiêu cực** (VD: \`〜おかげで\` hàm ý biết ơn kết quả tốt vs \`〜せいで\` đổ lỗi kết quả xấu).\n` +
				`  3. **Sai chủ thể hành động** (nhầm \`〜てあげる\` / \`〜てくれる\` hoặc Tôn kính ngữ / Khiêm nhường ngữ).\n` +
				`- **Chiến thuật 10 giây:** Gạch chân ngay vị ngữ cuối câu trước khi nhìn 4 đáp án A/B/C/D!`,
			followUpChips: [
				'Cho tôi làm thử 1 câu tương tự cùng bẫy này',
				'So sánh nhanh 4 đáp án trong câu',
				'Mẹo nhớ công thức nối không bị nhầm'
			]
		};
	}

	// Default: vocab
	const chipFocus =
		chip === 'vocab_collocations'
			? 'Cụm từ đi kèm (Collocations) & Trợ từ chuẩn'
			: chip === 'vocab_examples_3'
				? '3 Câu ví dụ thực tế phân tầng'
				: 'Phân biệt Sắc thái & Từ đồng nghĩa';

	return {
		replyRuby:
			`### Gia sư Từ vựng: **${target}** (${chipFocus})\n` +
			`- **Điểm cốt lõi cho người Việt:** Đừng chỉ nhớ 1 nghĩa Hán Việt rời rạc — hãy nhớ luôn **cụm trợ từ đi kèm** (VD: \`〜を[勉強]{べんきょう}する\`, \`[日本語]{にほんご}がわかる\`, \`[先生]{せんせい}に[相談]{そうだん}する\`).\n` +
			`- **Lưu ý sắc thái văn phong:** Từ gốc Thuần Nhật (*Wago* — âm Kun) thường mềm mại, dùng tự nhiên trong hội thoại hằng ngày; từ gốc Hán Nhật (*Kango* — âm On) mang sắc thái trang trọng hơn trong email, báo chí và công sở.\n` +
			`- **3 Câu ví dụ ứng dụng:**\n` +
			`  1. *(Cơ bản N5)* [毎日]{まいにち}[少]{すこ}しずつ[日本語]{にほんご}を[練習]{れんしゅう}しています。\n` +
			`  2. *(Hội thoại N4)* [分]{わ}からないことがあったら、いつでも[聞]{き}いてくださいね。\n` +
			`  3. *(Công sở N3–N2)* [詳細]{しょうさい}を[確認]{かくにん}の[上]{うえ}、あらためてご[連絡]{れんらく}いたします。`,
		followUpChips: [
			'Phân biệt với từ đồng nghĩa dễ nhầm nhất',
			'Từ này dùng với sếp có lịch sự không?',
			'Đặt 1 câu hội thoại Kaiwa ngắn với từ này'
		]
	};
}

async function fallbackExplainStream(
	req: AIExplainRequest,
	onEvent: (event: AIStreamEvent) => void,
	signal?: AbortSignal
): Promise<void> {
	onEvent({
		type: 'demo_notice',
		backendMode: 'local_demo',
		detailVi: 'Chế độ Gia sư Cục bộ (Offline Client Fallback)'
	});

	if (req.mode === 'register_check' || req.mode === 'deep_translate') {
		const analysis = analyzeJapaneseSentenceLocally(req.targetText);
		onEvent({
			type: 'register_breakdown',
			backendMode: 'local_demo',
			grammarFix: analysis.grammarFix,
			naturalnessScore: analysis.naturalnessScore,
			registerVariants: analysis.registerVariants
		});
		await streamTextChunks(analysis.explanationRuby, onEvent, signal);
		onEvent({
			type: 'turn_metadata',
			backendMode: 'local_demo',
			translationVi: analysis.translationVi,
			followUpChips: [
				'Khi nào dùng Tôn kính ngữ vs Khiêm nhường ngữ?',
				'Viết thành câu mở đầu email công việc',
				'Giải thích chi tiết trợ từ trong câu'
			]
		});
		return;
	}

	const tutor = buildLocalMicroTutorReply(req);
	await streamTextChunks(tutor.replyRuby, onEvent, signal);
	onEvent({
		type: 'turn_metadata',
		backendMode: 'local_demo',
		followUpChips: tutor.followUpChips
	});
}

async function fallbackChatStream(
	req: AIChatRequest,
	onEvent: (event: AIStreamEvent) => void,
	signal?: AbortSignal
): Promise<void> {
	onEvent({
		type: 'demo_notice',
		backendMode: 'local_demo',
		detailVi: 'Chế độ Gia sư Cục bộ (Offline Client Fallback)'
	});

	const msg = req.userMessage.trim();
	const lower = msg.toLowerCase();

	// Quick common learner error check on user turn
	let grammarFix: AIGrammarFix | undefined;
	if (msg.includes('面白いでした')) {
		grammarFix = {
			hasError: true,
			correctedRubyText: '[面白]{おもしろ}かったです',
			shortReasonVi: 'Tính từ đuôi -i chia quá khứ là 〜かったです, không dùng 〜でした.'
		};
	} else if (msg.includes('を相談')) {
		grammarFix = {
			hasError: true,
			correctedRubyText: '〜に[相談]{そうだん}する',
			shortReasonVi: 'Người bạn hỏi ý kiến với 相談する đi với trợ từ に, không dùng を.'
		};
	}

	if (req.mode === 'srs_recall') {
		const matchedIds: string[] = [];
		const targetPool = FALLBACK_SRS_TARGETS;
		for (const t of targetPool) {
			const cleanHead = t.headword.replace(/^〜/, '').replace(/する$/, '');
			const cleanRead = t.reading.replace(/する$/, '');
			if (
				(cleanHead && msg.includes(cleanHead)) ||
				(cleanRead && msg.includes(cleanRead)) ||
				(req.srsTargetIds?.includes(t.targetId) &&
					(msg.includes(cleanHead) || msg.includes(cleanRead)))
			) {
				matchedIds.push(t.targetId);
			}
		}

		onEvent({
			type: 'turn_evaluation',
			backendMode: 'local_demo',
			grammarFix,
			matchedSrsTargetIds: matchedIds
		});

		const replyRuby =
			matchedIds.length > 0
				? `[素晴]{すば}らしいですね！[目標]{もくひょう}のことばを[自然]{しぜん}な[文脈]{ぶんみゃく}で[使]{つか}えました！この[調子]{ちょうし}で、[残]{のこ}りのキーワードを[使]{つか}って[最近]{さいきん}の[勉強]{べんきょう}や[仕事]{しごと}についてもう[一文]{いちぶん}[話]{はな}してみませんか？`
				: `いい[文]{ぶん}ですね！では、[上]{うえ}のミッションバーにあることばを[一]{ひと}つ[選]{えら}んで、「[難]{むずか}しい[課題]{かだい}に[出会]{であ}ったときどうするか」を[自分]{じぶん}のことばで[表現]{ひょうげん}してみてください！`;

		const translationVi =
			matchedIds.length > 0
				? 'Tuyệt vời! Bạn đã vận dụng từ mục tiêu rất tự nhiên đúng ngữ cảnh! Hãy thừa thắng xông lên dùng nốt các từ khóa còn lại để kể thêm 1 câu về việc học hoặc công việc gần đây nhé?'
				: 'Câu hay lắm! Bây giờ hãy chọn 1 từ khóa trên thanh nhiệm vụ phía trên và diễn tả bằng lời của bạn: "Khi gặp bài tập khó bạn sẽ xử lý thế nào?" nhé!';

		await streamTextChunks(replyRuby, onEvent, signal);
		onEvent({
			type: 'turn_metadata',
			backendMode: 'local_demo',
			translationVi,
			suggestedReplies: [
				{
					level: 'basic',
					labelVi: 'Gợi ý khung câu 1',
					japaneseRubyText: '[難]{むずか}しくても[絶対]{ぜったい}に[諦]{あきら}めません。'
				},
				{
					level: 'standard',
					labelVi: 'Gợi ý khung câu 2',
					japaneseRubyText: '[分]{わ}からないときは[先生]{せんせい}に[相談]{そうだん}して[確認]{かくにん}します。'
				},
				{
					level: 'native',
					labelVi: 'Gợi ý khung câu 3',
					japaneseRubyText: '[忙]{いそが}しいにもかかわらず、[毎日]{まいにち}[日本語]{にほんご}を[続]{つづ}けています。'
				}
			]
		});
		return;
	}

	// Mode 2: Scenario Roleplay
	const scenario =
		KAIWA_SCENARIOS.find((s) => s.id === req.scenarioId) ?? KAIWA_SCENARIOS[0];
	const alreadyDone = new Set(
		(req.missions ?? []).filter((m) => m.isCompleted).map((m) => m.id)
	);
	const newlyCompleted: string[] = [];

	for (const mDef of scenario.missions) {
		if (alreadyDone.has(mDef.id)) continue;
		const hit = mDef.matchKeywords.some((kw) => lower.includes(kw.toLowerCase()));
		if (hit) {
			newlyCompleted.push(mDef.id);
			alreadyDone.add(mDef.id);
		}
	}

	// If user typed a meaningful Japanese reply (>= 4 chars) and no keyword hit yet, advance current first uncompleted mission smoothly
	if (newlyCompleted.length === 0 && msg.length >= 4) {
		const firstPending = scenario.missions.find((m) => !alreadyDone.has(m.id));
		if (firstPending) {
			newlyCompleted.push(firstPending.id);
			alreadyDone.add(firstPending.id);
		}
	}

	onEvent({
		type: 'turn_evaluation',
		backendMode: 'local_demo',
		grammarFix,
		completedMissionIds: newlyCompleted
	});

	// Pick response corresponding to the highest completed mission step
	let chosenReplyRuby = scenario.missions[0].nextAiReplyRuby;
	let chosenReplyVi = scenario.missions[0].nextAiReplyVi;
	let chosenSuggestions: AISuggestedReply[] = scenario.missions[0].nextSuggestions;

	for (const mDef of scenario.missions) {
		if (alreadyDone.has(mDef.id)) {
			chosenReplyRuby = mDef.nextAiReplyRuby;
			chosenReplyVi = mDef.nextAiReplyVi;
			chosenSuggestions = mDef.nextSuggestions;
		}
	}

	await streamTextChunks(chosenReplyRuby, onEvent, signal);

	onEvent({
		type: 'turn_metadata',
		backendMode: 'local_demo',
		translationVi: chosenReplyVi,
		suggestedReplies: chosenSuggestions
	});
}

/**
 * Streams `POST /api/v1/ai/explain` (Mode 1 Contextual Micro-Tutor & Mode 3 3-Register Checker)
 * as NDJSON `AIStreamEvent`s, with automatic client-side pedagogical fallback if Go API is offline.
 */
export async function streamAiExplain(
	req: AIExplainRequest,
	onEvent: (event: AIStreamEvent) => void,
	signal?: AbortSignal
): Promise<void> {
	const status = await postNdjsonWithRetry('/api/v1/ai/explain', req, onEvent, signal);
	if (status === 'fallback' && !signal?.aborted) {
		await fallbackExplainStream(req, onEvent, signal);
	}
}

/**
 * Streams `POST /api/v1/ai/chat` (Mode 2 JLPT Scenario Roleplay & Mode 4 SRS Active Recall)
 * as NDJSON `AIStreamEvent`s, with automatic client-side dialogue fallback if Go API is offline.
 */
export async function streamAiChat(
	req: AIChatRequest,
	onEvent: (event: AIStreamEvent) => void,
	signal?: AbortSignal
): Promise<void> {
	const status = await postNdjsonWithRetry('/api/v1/ai/chat', req, onEvent, signal);
	if (status === 'fallback' && !signal?.aborted) {
		await fallbackChatStream(req, onEvent, signal);
	}
}
