<script lang="ts">
	import {
		BookCheck,
		BookOpen,
		CheckCircle2,
		Cpu,
		ExternalLink,
		FileText,
		GitBranch,
		Newspaper,
		PenTool,
		Puzzle,
		Scale,
		Sparkles
	} from '@lucide/svelte';
	import DuroPenguinLogo from '$components/brand/DuroPenguinLogo.svelte';

	interface CreditSource {
		name: string;
		maintainer: string;
		license: string;
		url: `https://${string}`;
		coverageVi: string;
		usageVi: string;
	}

	interface EngineCredit {
		name: string;
		license: string;
		roleVi: string;
	}

	const CORPUS_HIGHLIGHTS = [
		{
			key: 'vocab',
			metric: '1.481',
			label: 'Từ vựng Nhật–Việt (N5–N1)',
			source: 'JMdict & biên soạn gốc Duro'
		},
		{
			key: 'kanji',
			metric: '440',
			label: 'Chữ Hán KanjiVG thật',
			source: 'KanjiVG CC BY-SA 3.0 & KANJIDIC2'
		},
		{
			key: 'radicals',
			metric: '214/214',
			label: 'Bộ thủ Kangxi đầy đủ',
			source: 'KRADFILE & Unihan Hán Việt'
		},
		{
			key: 'grammar',
			metric: '137 · 12 trục',
			label: 'Ngữ pháp & Bản đồ Tri thức',
			source: 'Ma trận đối chiếu sư phạm Duro'
		},
		{
			key: 'examples',
			metric: '466',
			label: 'Câu ví dụ song ngữ Ruby',
			source: 'Tatoeba CC BY 2.0 & Duro'
		},
		{
			key: 'news-jlpt',
			metric: '18 báo · 14 đề',
			label: 'DURO 新聞 & Đề CBT N5–N1 / JFT',
			source: 'Biên soạn gốc độc lập bởi Duro'
		}
	] as const;

	const OPEN_DATA_SOURCES: CreditSource[] = [
		{
			name: 'KanjiVG (Kanji Vector Graphics)',
			maintainer: 'Ulrich Apel & KanjiVG Contributors',
			license: 'CC BY-SA 3.0',
			url: 'https://kanjivg.tagaini.net/',
			coverageVi: 'Nét viết chuẩn MEXT cho 440 chữ Hán trong gói kanjivg-bundle.json',
			usageVi:
				'Cung cấp dữ liệu đường cong Vector SVG hệ tọa độ 109×109, thứ tự nét chuẩn MEXT và cấu trúc bộ thủ/thanh phù cho Vở tập chép Genkouyoushi, chấm nét 5 cổng Fréchet, nhận dạng chữ viết tay 1-vs-N và Xuất PDF A4.'
		},
		{
			name: 'EDRDG — JMdict, KANJIDIC2 & KRADFILE / RADKFILE',
			maintainer: 'Electronic Dictionary Research and Development Group (Founded by Prof. Jim Breen)',
			license: 'CC BY-SA 4.0',
			url: 'https://www.edrdg.org/edrdg/licence.html',
			coverageVi: '1.481 mục từ vựng, 440 Hán tự & ma trận 214 bộ thủ Kangxi',
			usageVi:
				'Nguồn dữ liệu nền tảng cho mục từ vựng tiếng Nhật, phân loại từ loại (Ichidan/Godan/Suru/Tính từ), thông tin chữ Hán (số nét, âm On/Kun, phân cấp) và ma trận phân rã trọn bộ 214 bộ thủ Kangxi.'
		},
		{
			name: 'Unicode Unihan Database (kVietnamese, kDefinition & kRSUnicode)',
			maintainer: 'The Unicode Consortium',
			license: 'Unicode License v3',
			url: 'https://www.unicode.org/copyright.html',
			coverageVi: 'Ánh xạ Âm Hán Việt chuẩn học thuật & chỉ số bộ thủ Unicode',
			usageVi:
				'Đối chiếu chuẩn xác Âm Hán Việt cho toàn bộ kho chữ Hán, hỗ trợ tìm kiếm tiếng Việt không dấu (đ → d) và xây dựng quy luật chuyển âm Hán Việt ⇄ Âm On.'
		},
		{
			name: 'Kanjium Pitch Accent Dataset',
			maintainer: 'Uros Ozimek (Kanjium Project)',
			license: 'CC BY-SA 4.0 / MIT',
			url: 'https://github.com/mifunetoshiro/kanjium',
			coverageVi: 'Trọng âm chuẩn Tokyo cho mục từ cốt lõi',
			usageVi:
				'Thông tin vị trí hạ giọng (dropAfterMora) phục vụ vẽ biểu đồ cao độ trọng âm chuẩn Tokyo (Heiban, Atamadaka, Nakadaka, Odaka).'
		},
		{
			name: 'Japanese WordNet',
			maintainer: 'National Institute of Information and Communications Technology (NICT) & Bond Lab',
			license: 'WordNet License',
			url: 'https://bond-lab.github.io/wnja/',
			coverageVi: 'Liên kết từ đồng nghĩa, trái nghĩa & sắc thái',
			usageVi:
				'Mạng lưới liên kết ngữ nghĩa giúp người học mở rộng vốn từ có hệ thống và đối chiếu cặp tự động từ ⇄ tha động từ.'
		},
		{
			name: 'Tatoeba Project Bilingual Sentence Corpus',
			maintainer: 'Tatoeba Community Contributors',
			license: 'CC BY 2.0 FR',
			url: 'https://tatoeba.org/en/terms_of_use',
			coverageVi: 'Nguồn tham chiếu kho 466 câu ví dụ ngữ cảnh',
			usageVi:
				'Kho câu ví dụ đa ngữ cảnh thực tế kết hợp cùng bộ câu mẫu có Furigana Ruby biên soạn gốc bởi đội ngũ sư phạm Duro.'
		},
		{
			name: 'Wiktionary (Japanese & Vietnamese Extracts)',
			maintainer: 'Wikimedia Foundation & Wiktionary Contributors',
			license: 'CC BY-SA 4.0',
			url: 'https://www.wiktionary.org/',
			coverageVi: 'Tham chiếu định nghĩa Nhật–Nhật & sắc thái mở',
			usageVi:
				'Tham chiếu bổ trợ nghĩa tiếng Việt, ghi chú sắc thái sử dụng và định nghĩa Nhật–Nhật (Tab Nhật–Nhật) cho chế độ tra cứu toàn diện.'
		}
	];

	const DURO_ORIGINAL_SOURCE = {
		name: 'Kho Việt–Nhật, Báo chí DURO 新聞 & Đề thi thử JLPT',
		maintainer: 'Đội ngũ Sư phạm & Biên soạn Gốc Duro',
		license: 'Original Content · Duro',
		coverageVi: '18 bài báo minh họa, 12 trục Ngữ pháp (137 mẫu) & 14 đề CBT N5–N1 / JFT-Basic A2',
		usageVi:
			'Toàn bộ phần giải nghĩa tiếng Việt sư phạm, lỗi sai thường gặp, Ma trận 12 trục đối chiếu ngữ pháp, 18 bài báo đọc hiểu DURO 新聞 (Easy & Hard News) kèm ảnh minh họa và 14 đề luyện tập mô phỏng CBT đều do Duro biên soạn gốc độc lập.'
	};

	const OPEN_SOURCE_ENGINES: EngineCredit[] = [
		{
			name: 'Go 1.24 & SQLite FTS5 (WAL Mode)',
			license: 'BSD-3-Clause / Public Domain',
			roleVi: 'Máy chủ API hiệu năng cao, chỉ mục tìm kiếm toàn văn FTS5 dưới 3ms, đồng bộ 2 chiều và quản trị RBAC.'
		},
		{
			name: 'Google Gemini API & Vertex AI Express',
			license: 'Google AI Platform',
			roleVi: 'Nền tảng mô hình ngôn ngữ lớn phục vụ Gia sư Duro AI Sensei, giải thích ngữ cảnh, chấm văn phong 3 lớp & BYOK.'
		},
		{
			name: 'Kagome v2 + MeCab-IPADIC',
			license: 'MIT / IPADIC',
			roleVi: 'Bộ tách từ hình thái học tiếng Nhật thuần Go kết hợp bộ khôi phục từ đã chia (4-layer BFS De-inflector).'
		},
		{
			name: 'Open Spaced Repetition FSRS v5 (ts-fsrs)',
			license: 'MIT',
			roleVi: 'Thuật toán lặp lại ngắt quãng thế hệ mới dự báo đường cong quên và lịch ôn tập tối ưu.'
		},
		{
			name: 'WanaKana & BudouX',
			license: 'MIT / Apache-2.0',
			roleVi: 'Chuyển đổi Romaji ⇄ Hiragana/Katakana tức thì và ngắt cụm chữ Nhật tự nhiên khi đọc báo.'
		},
		{
			name: 'Svelte 5, SvelteKit 2, Tailwind CSS v4, Dexie.js & Lucide Icons',
			license: 'MIT / ISC',
			roleVi: 'Kiến trúc Offline-first IndexedDB, Web Workers tra cứu tức thì và bộ biểu tượng vector đồng nhất.'
		}
	];
</script>

<svelte:head>
	<title>Bản Quyền &amp; Ghi Công Dữ Liệu Mở | Duro</title>
</svelte:head>

<div class="space-y-6">
	<!-- Hero Attribution Statement -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-6 shadow-[var(--shadow-card)]">
		<div class="flex items-start gap-3.5">
			<DuroPenguinLogo size={44} class="shrink-0 rounded-2xl shadow-xs" />
			<div>
				<h1 class="text-lg font-extrabold text-text-primary sm:text-xl">
					Ghi Công Bản Quyền &amp; Cam Kết Dữ Liệu Mở Minh Bạch
				</h1>
				<p class="mt-1 text-xs leading-relaxed text-text-secondary sm:text-sm">
					Duro được xây dựng trên nền tảng tri thức mở hợp pháp của cộng đồng ngôn ngữ học Nhật Bản quốc tế (KanjiVG, EDRDG JMdict/KANJIDIC2/KRADFILE, Unicode Unihan, Kagome IPADIC, FSRS v5) kết hợp cùng Kho Việt–Nhật, Báo chí <strong class="font-jp text-text-primary">DURO 新聞</strong>, Ma trận 12 trục Ngữ pháp và 14 Đề thi thử JLPT/JFT biên soạn gốc bởi Duro. Chúng tôi trân trọng cảm ơn và tuân thủ đầy đủ điều khoản ghi công của từng nguồn dữ liệu.
				</p>
			</div>
		</div>

		<!-- Corpus Scale Summary Grid -->
		<div class="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
			{#each CORPUS_HIGHLIGHTS as item (item.key)}
				<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
					<div class="flex items-center gap-1.5 text-brand-yellow-text">
						{#if item.key === 'vocab'}
							<BookOpen class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						{:else if item.key === 'kanji'}
							<PenTool class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						{:else if item.key === 'radicals'}
							<Puzzle class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						{:else if item.key === 'grammar'}
							<GitBranch class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						{:else if item.key === 'examples'}
							<FileText class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						{:else}
							<Newspaper class="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						{/if}
						<span class="text-sm font-extrabold text-text-primary">{item.metric}</span>
					</div>
					<p class="mt-0.5 text-xs font-bold text-text-primary">{item.label}</p>
					<p class="mt-0.5 text-[11px] text-text-muted">{item.source}</p>
				</div>
			{/each}
		</div>
	</section>

	<!-- Open Lexicographical, Vector & Original Datasets -->
	<section class="space-y-3">
		<div class="flex items-center gap-2 px-1">
			<Scale class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<h2 class="text-sm font-extrabold tracking-wide text-text-primary uppercase">
				Các Bộ Dữ Liệu Mở &amp; Học Liệu Biên Soạn Gốc
			</h2>
		</div>

		<div class="grid grid-cols-1 gap-3.5 md:grid-cols-2">
			{#each OPEN_DATA_SOURCES as src (src.name)}
				<article
					class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-surface p-4 shadow-[var(--shadow-card)]"
				>
					<div>
						<div class="flex items-start justify-between gap-2">
							<h3 class="text-sm font-extrabold text-text-primary">{src.name}</h3>
							<span
								class="shrink-0 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
							>
								{src.license}
							</span>
						</div>
						<p class="mt-1 text-[11px] font-semibold text-text-muted">{src.maintainer}</p>
						<p class="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-brand-yellow-text">
							<Sparkles class="h-3 w-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
							<span>{src.coverageVi}</span>
						</p>
						<p class="mt-1.5 text-xs leading-relaxed text-text-secondary">{src.usageVi}</p>
					</div>

					<div class="mt-3 border-t border-border-default pt-2.5">
						<a
							href={src.url}
							target="_blank"
							rel="noopener noreferrer"
							class="inline-flex items-center gap-1 text-xs font-bold text-brand-yellow-text hover:underline"
						>
							Xem giấy phép gốc
							<ExternalLink class="h-3 w-3" strokeWidth={1.8} aria-hidden="true" />
						</a>
					</div>
				</article>
			{/each}

			<article
				class="flex flex-col justify-between rounded-2xl border border-brand-yellow/60 bg-bg-surface p-4 shadow-[var(--shadow-card)]"
			>
				<div>
					<div class="flex items-start justify-between gap-2">
						<h3 class="text-sm font-extrabold text-text-primary">{DURO_ORIGINAL_SOURCE.name}</h3>
						<span
							class="shrink-0 rounded-full border border-brand-yellow bg-bg-yellow-soft px-2.5 py-0.5 text-[10px] font-extrabold text-text-on-yellow"
						>
							{DURO_ORIGINAL_SOURCE.license}
						</span>
					</div>
					<p class="mt-1 text-[11px] font-semibold text-text-muted">{DURO_ORIGINAL_SOURCE.maintainer}</p>
					<p class="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-brand-yellow-text">
						<Sparkles class="h-3 w-3 shrink-0" strokeWidth={1.8} aria-hidden="true" />
						<span>{DURO_ORIGINAL_SOURCE.coverageVi}</span>
					</p>
					<p class="mt-1.5 text-xs leading-relaxed text-text-secondary">{DURO_ORIGINAL_SOURCE.usageVi}</p>
				</div>

				<div class="mt-3 border-t border-border-default pt-2.5">
					<span class="inline-flex items-center gap-1 text-xs font-bold text-text-secondary">
						<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						Biên soạn sư phạm độc lập cho người Việt học tiếng Nhật
					</span>
				</div>
			</article>
		</div>
	</section>

	<!-- Open-Source Software Engines & Original Content Pledge -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<Cpu class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<h2>Nền Tảng Công Nghệ &amp; Thư Viện Mã Nguồn Mở (Go, SQLite, Gemini, FSRS v5)</h2>
		</div>

		<ul class="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
			{#each OPEN_SOURCE_ENGINES as engine (engine.name)}
				<li class="rounded-xl border border-border-default bg-bg-canvas p-3.5">
					<div class="flex items-center justify-between gap-2">
						<span class="text-xs font-extrabold text-text-primary">{engine.name}</span>
						<span
							class="shrink-0 rounded-full border border-border-strong bg-bg-surface px-2 py-0.5 text-[10px] font-bold text-text-secondary"
						>
							{engine.license}
						</span>
					</div>
					<p class="mt-1 text-xs leading-relaxed text-text-secondary">{engine.roleVi}</p>
				</li>
			{/each}
		</ul>

		<div class="mt-4 flex items-start gap-2.5 rounded-xl border border-brand-yellow/40 bg-bg-yellow-tint/60 p-3.5 text-xs leading-relaxed font-medium text-text-on-yellow">
			<BookCheck class="mt-0.5 h-4 w-4 shrink-0 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
			<p>
				<strong>Chính sách Chia sẻ Tương đồng (ShareAlike):</strong> Các phần dữ liệu từ điển phái sinh từ EDRDG JMdict / KANJIDIC2 / KRADFILE (CC BY-SA 4.0) và dữ liệu vector nét viết 440 chữ Hán từ KanjiVG (CC BY-SA 3.0) tiếp tục được Duro bảo toàn quyền ghi công và chia sẻ theo đúng giấy phép tương ứng. JLPT là nhãn hiệu đã đăng ký của Japan Foundation và JEES; toàn bộ bài đọc <strong class="font-jp">DURO 新聞</strong> và 14 đề thi thử CBT N5–N1 / JFT-Basic A2 trên Duro là học liệu mô phỏng biên soạn độc lập phục vụ người tự học.
			</p>
		</div>
	</section>
</div>
