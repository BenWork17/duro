<script lang="ts">
	import { BookCheck, ExternalLink, Scale } from '@lucide/svelte';
	import DuroPenguinLogo from '$components/brand/DuroPenguinLogo.svelte';

	interface CreditSource {
		name: string;
		maintainer: string;
		license: string;
		url: string;
		usageVi: string;
	}

	const OPEN_DATA_SOURCES: CreditSource[] = [
		{
			name: 'EDRDG — JMdict, KANJIDIC2 & KRADFILE2 / RADKFILE',
			maintainer: 'Electronic Dictionary Research and Development Group (Founded by Prof. Jim Breen)',
			license: 'CC BY-SA 4.0',
			url: 'https://www.edrdg.org/edrdg/licence.html',
			usageVi:
				'Nguồn dữ liệu nền tảng cho mục từ vựng tiếng Nhật, phân loại từ loại, thông tin chữ Hán (số nét, âm On/Kun, cấp độ) và ma trận phân rã 214 bộ thủ Kangxi.'
		},
		{
			name: 'Unicode Unihan Database (kVietnamese & kDefinition)',
			maintainer: 'The Unicode Consortium',
			license: 'Unicode License v3',
			url: 'https://www.unicode.org/copyright.html',
			usageVi:
				'Đối chiếu chuẩn xác Âm Hán Việt chuẩn học thuật cho hàng nghìn chữ Hán và xây dựng quy tắc chuyển âm Hán Việt ⇄ Âm On.'
		},
		{
			name: 'KanjiVG (Kanji Vector Graphics)',
			maintainer: 'Ulrich Apel & KanjiVG Contributors',
			license: 'CC BY-SA 3.0',
			url: 'https://kanjivg.tagaini.net/',
			usageVi:
				'Dữ liệu đường cong Vector SVG hệ tọa độ 109×109, thứ tự nét chuẩn MEXT, phân nhóm bộ thủ/thanh phù cho Vở tập chép Genkouyoushi, chấm nét 5 cổng Fréchet và Xuất PDF A4.'
		},
		{
			name: 'Kanjium Pitch Accent Dataset',
			maintainer: 'Uros Ozimek (Kanjium Project)',
			license: 'CC BY-SA 4.0 / MIT',
			url: 'https://github.com/mifunetoshiro/kanjium',
			usageVi:
				'Thông tin vị trí hạ giọng (dropAfterMora) vẽ biểu đồ cao độ trọng âm chuẩn Tokyo (Heiban, Atamadaka, Nakadaka, Odaka).'
		},
		{
			name: 'Japanese WordNet',
			maintainer: 'National Institute of Information and Communications Technology (NICT) & Bond Lab',
			license: 'WordNet License',
			url: 'https://bond-lab.github.io/wnja/',
			usageVi:
				'Mạng lưới từ đồng nghĩa, trái nghĩa và liên kết ngữ nghĩa giúp người học mở rộng vốn từ có hệ thống.'
		},
		{
			name: 'Tatoeba Project Bilingual Sentence Corpus',
			maintainer: 'Tatoeba Community Contributors',
			license: 'CC BY 2.0 FR',
			url: 'https://tatoeba.org/en/terms_of_use',
			usageVi:
				'Kho câu ví dụ thực tế đa ngữ cảnh kết hợp cùng bộ câu mẫu biên soạn gốc bởi đội ngũ sư phạm Duro.'
		},
		{
			name: 'Wiktionary (Japanese & Vietnamese Extracts)',
			maintainer: 'Wikimedia Foundation & Wiktionary Contributors',
			license: 'CC BY-SA 4.0',
			url: 'https://www.wiktionary.org/',
			usageVi:
				'Tham chiếu bổ trợ nghĩa tiếng Việt, ghi chú sắc thái sử dụng và định nghĩa Nhật–Nhật mở.'
		}
	];

	const OPEN_SOURCE_ENGINES = [
		'Kagome v2 + MeCab-IPADIC (MIT / IPADIC License) — Bộ tách từ hình thái học tiếng Nhật thuần Go.',
		'Open Spaced Repetition FSRS v5 / ts-fsrs (MIT License) — Thuật toán dự báo đường cong quên hiện đại.',
		'WanaKana (MIT License) & BudouX (Apache-2.0 License) — Chuyển đổi Romaji ⇄ Kana & ngắt cụm chữ Nhật tự nhiên.',
		'Svelte 5, SvelteKit 2, Tailwind CSS v4, Dexie.js & Lucide Icons (MIT / ISC Licenses).'
	];
</script>

<svelte:head>
	<title>Bản Quyền & Ghi Công Dữ Liệu Mở | Duro</title>
</svelte:head>

<div class="space-y-6">
	<!-- Hero Attribution Statement -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-6 shadow-[var(--shadow-card)]">
		<div class="flex items-start gap-3.5">
			<DuroPenguinLogo size={44} class="shrink-0 rounded-2xl shadow-xs" />
			<div>
				<h1 class="text-lg font-extrabold text-text-primary sm:text-xl">
					Ghi Công Bản Quyền & Cam Kết Dữ Liệu Mở Minh Bạch
				</h1>
				<p class="mt-1 text-xs text-text-secondary leading-relaxed sm:text-sm">
					Duro được xây dựng trên nền tảng tri thức mở hợp pháp của cộng đồng ngôn ngữ học Nhật Bản quốc tế kết hợp với nội dung sư phạm biên soạn gốc (Duro Curated News, Ma trận 12 trục Ngữ pháp & Đề luyện tập CBT tự biên soạn). Chúng tôi trân trọng cảm ơn và tuân thủ đầy đủ điều khoản ghi công của từng nguồn dữ liệu dưới đây.
				</p>
			</div>
		</div>
	</section>

	<!-- Open Lexicographical & Vector Datasets -->
	<section class="space-y-3">
		<div class="flex items-center gap-2 px-1">
			<Scale class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<h2 class="text-sm font-extrabold tracking-wide text-text-primary uppercase">
				Các Bộ Dữ Liệu Từ Điển, Hán Tự & Câu Mẫu Mở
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
						<p class="mt-2 text-xs text-text-secondary leading-relaxed">{src.usageVi}</p>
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
		</div>
	</section>

	<!-- Open-Source Software Engines & Original Content Pledge -->
	<section class="rounded-2xl border border-border-default bg-bg-surface p-5 shadow-[var(--shadow-card)]">
		<div class="flex items-center gap-2 text-sm font-extrabold text-text-primary">
			<BookCheck class="h-4 w-4 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
			<h2>Thư Viện Mã Nguồn Mở & Nội Dung Sư Phạm Gốc Duro</h2>
		</div>

		<ul class="mt-3 space-y-2 text-xs text-text-secondary">
			{#each OPEN_SOURCE_ENGINES as line (line)}
				<li class="rounded-xl bg-bg-canvas px-3.5 py-2 font-medium text-text-primary">
					• {line}
				</li>
			{/each}
		</ul>

		<p class="mt-4 rounded-xl border border-brand-yellow/40 bg-bg-yellow-tint/60 p-3.5 text-xs font-medium text-text-on-yellow leading-relaxed">
			<strong>Chính sách Chia sẻ Tương đồng (ShareAlike):</strong> Các phần dữ liệu từ điển phái sinh từ JMdict/KANJIDIC2 (CC BY-SA 4.0) và vector nét chữ từ KanjiVG (CC BY-SA 3.0) tiếp tục được Duro bảo toàn quyền ghi công và chia sẻ theo đúng giấy phép tương ứng. JLPT là nhãn hiệu đã đăng ký của Japan Foundation và JEES; các đề luyện tập trên Duro là học liệu mô phỏng biên soạn độc lập phục vụ người tự học.
		</p>
	</section>
</div>
