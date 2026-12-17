<script lang="ts">
	import { resolve } from '$app/paths';
	import {
		ArrowRight,
		BookmarkPlus,
		CheckCircle2,
		Flame,
		FolderOpen,
		Layers,
		Plus,
		Search,
		Sparkles,
		Upload
	} from '@lucide/svelte';

	interface Props {
		open: boolean;
		onDismiss: () => void;
		onOpenCreateAction?: () => void;
		onOpenByodModal?: () => void;
		variant?: 'root' | 'folder';
		folderName?: string;
	}

	let {
		open,
		onDismiss,
		onOpenCreateAction,
		onOpenByodModal,
		variant = 'root',
		folderName = 'Sổ tay hiện tại'
	}: Props = $props();
</script>

{#if open}
	<section
		aria-label="Hướng dẫn thao tác Sổ tay Cá nhân và Ôn tập FSRS"
		data-notebook-onboarding-guide
		class="rounded-2xl border border-brand-yellow bg-bg-surface p-5 shadow-card sm:p-6"
	>
		<div class="flex flex-wrap items-start justify-between gap-3 border-b border-border-default pb-4">
			<div>
				<span
					class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
				>
					<Sparkles class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					{variant === 'root'
						? 'Làm quen trong 30 giây · 3 Bước Thực Hành Nhanh Cho Người Mới'
						: `Mẹo thao tác nhanh trong "${folderName}"`}
				</span>
				<h2 class="mt-1.5 text-lg font-bold text-text-primary sm:text-xl">
					{variant === 'root'
						? 'Cách dùng Sổ tay Cá nhân để Lưu từ 1 chạm & Không Bao Giờ Quên'
						: '3 Cách Thêm từ & Luyện phản xạ trực tiếp trong Sổ tay này'}
				</h2>
			</div>

			<button
				type="button"
				onclick={onDismiss}
				class="inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-subtle px-3.5 py-2 text-xs font-bold text-text-primary transition hover:border-brand-yellow hover:bg-bg-yellow-tint"
			>
				<CheckCircle2 class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
				<span>Đã hiểu, thu gọn hướng dẫn</span>
			</button>
		</div>

		{#if variant === 'root'}
			<div class="mt-4 grid gap-3.5 md:grid-cols-3">
				<!-- BƯỚC 1 -->
				<article
					class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-canvas p-4"
				>
					<div>
						<div class="flex items-center gap-2">
							<span
								class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-bg-yellow-soft text-xs font-bold text-brand-yellow-text"
							>
								1
							</span>
							<span
								class="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-brand-yellow-text"
							>
								<BookmarkPlus class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Bước 1 · Gom từ
							</span>
						</div>
						<h3 class="mt-2 text-sm font-bold text-text-primary">
							Lưu từ 1 chạm khi Tra từ & Đọc báo
						</h3>
						<p class="mt-1 text-xs leading-relaxed text-text-secondary">
							Khi tra bất kỳ từ vựng, chữ Hán hay mẫu ngữ pháp nào, bấm nút
							<strong class="text-text-primary">Lưu vào Sổ tay</strong> để cất vào đúng chủ đề bạn đang
							học.
						</p>
					</div>

					<div class="mt-3.5 pt-1">
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
						<a href="{resolve('/search')}?q=%E5%8B%89%E5%BC%B7"
							class="inline-flex items-center gap-1.5 rounded-xl bg-bg-yellow-soft px-3.5 py-2 text-xs font-bold text-text-on-yellow transition hover:bg-brand-yellow"
						>
							<Search class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Tra thử & Lưu từ mẫu</span>
							<ArrowRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						</a>
					</div>
				</article>

				<!-- BƯỚC 2 -->
				<article
					class="flex flex-col justify-between rounded-2xl border border-border-default bg-bg-canvas p-4"
				>
					<div>
						<div class="flex items-center gap-2">
							<span
								class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-bg-yellow-soft text-xs font-bold text-brand-yellow-text"
							>
								2
							</span>
							<span
								class="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-brand-yellow-text"
							>
								<FolderOpen class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Bước 2 · Tổ chức
							</span>
						</div>
						<h3 class="mt-2 text-sm font-bold text-text-primary">
							Tổ chức Sổ tay 2 tầng hoặc Nhập danh sách có sẵn
						</h3>
						<p class="mt-1 text-xs leading-relaxed text-text-secondary">
							Bạn có thể tạo <strong class="text-text-primary">Sổ tay lớn</strong> (VD:
							<em>Chinh phục N3</em>) và các <strong class="text-text-primary">Bài học con</strong> bên
							trong, hoặc nhập CSV/TSV xuất từ Excel hoặc Anki lên trong vài giây.
						</p>
					</div>

					<div class="mt-3.5 flex flex-wrap gap-1.5 pt-1">
						{#if onOpenCreateAction}
							<button
								type="button"
								onclick={onOpenCreateAction}
								class="inline-flex items-center gap-1 rounded-xl bg-bg-yellow-soft px-3 py-2 text-xs font-bold text-text-on-yellow transition hover:bg-brand-yellow"
							>
								<Plus class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Mở khung tạo sổ</span>
							</button>
						{/if}
						{#if onOpenByodModal}
							<button
								type="button"
								onclick={onOpenByodModal}
								class="inline-flex items-center gap-1 rounded-xl border border-border-strong bg-bg-surface px-3 py-2 text-xs font-bold text-text-primary transition hover:border-brand-yellow hover:bg-bg-yellow-tint"
							>
								<Upload class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
								<span>Nhập CSV/TSV xuất từ Excel hoặc Anki</span>
							</button>
						{/if}
					</div>
				</article>

				<!-- BƯỚC 3 -->
				<article
					class="flex flex-col justify-between rounded-2xl border border-[#F2CF6B] bg-bg-yellow-tint/55 p-4"
				>
					<div>
						<div class="flex items-center gap-2">
							<span
								class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-yellow text-xs font-bold text-text-on-yellow"
							>
								3
							</span>
							<span
								class="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide text-brand-yellow-text"
							>
								<Flame class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
								Bước 3 · Khắc sâu
							</span>
						</div>
						<h3 class="mt-2 text-sm font-bold text-text-primary">
							Bấm "Ôn tập FSRS" để Không Bao Giờ Quên
						</h3>
						<p class="mt-1 text-xs leading-relaxed text-text-secondary">
							Sổ tay không chỉ để cất từ — mỗi thẻ bạn lưu được thuật toán
							<strong class="text-text-primary">FSRS v5</strong> tự tính thời điểm sắp quên và đưa vào
							phiên <strong class="text-text-primary">"15 Phút Chống Quên"</strong> hằng ngày.
						</p>
					</div>

					<div class="mt-3.5 pt-1">
						<a
							href={resolve('/study')}
							class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-3.5 py-2 text-xs font-bold text-text-on-yellow shadow-xs transition hover:bg-brand-yellow-hover"
						>
							<Flame class="h-3.5 w-3.5 text-text-on-yellow" strokeWidth={1.8} aria-hidden="true" />
							<span>Bắt đầu phiên ôn FSRS</span>
							<ArrowRight class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						</a>
					</div>
				</article>
			</div>
		{:else}
			<div class="mt-4 grid gap-3 md:grid-cols-3">
				<div class="rounded-2xl border border-border-default bg-bg-canvas p-3.5">
					<div class="inline-flex items-center gap-1.5 text-xs font-bold text-brand-yellow-text">
						<Plus class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						<span>Bước 1 · Bổ sung thẻ mới</span>
					</div>
					<p class="mt-1 text-xs text-text-secondary">
						Bấm <strong class="text-text-primary">Thêm mục mới</strong> để ghi nhanh từ vựng / ngữ pháp
						kèm câu ví dụ Furigana, hoặc nhập CSV/TSV xuất từ Excel hoặc Anki lên sổ này.
					</p>
					{#if onOpenCreateAction}
						<button
							type="button"
							onclick={onOpenCreateAction}
							class="mt-2.5 inline-flex items-center gap-1 rounded-xl bg-bg-yellow-soft px-3 py-1.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow"
						>
							<Plus class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Ghi nhanh 1 thẻ vào sổ</span>
						</button>
					{/if}
				</div>

				<div class="rounded-2xl border border-border-default bg-bg-canvas p-3.5">
					<div class="inline-flex items-center gap-1.5 text-xs font-bold text-brand-yellow-text">
						<Layers class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						<span>Bước 2 · Luyện ngay 4 chế độ</span>
					</div>
					<p class="mt-1 text-xs text-text-secondary">
						Chuyển đổi giữa <strong class="text-text-primary">Flashcard 2 chiều</strong>,
						<strong class="text-text-primary">Trắc nghiệm Quiz</strong> và
						<strong class="text-text-primary">Ghép cặp phản xạ</strong> để ôn nóng ngay cả khi thẻ chưa
						tới hạn.
					</p>
					{#if onOpenByodModal}
						<button
							type="button"
							onclick={onOpenByodModal}
							class="mt-2.5 inline-flex items-center gap-1 rounded-xl border border-border-strong bg-bg-surface px-3 py-1.5 text-xs font-bold text-text-primary hover:bg-bg-yellow-tint"
						>
							<Upload class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
							<span>Nhập CSV/TSV xuất từ Excel hoặc Anki</span>
						</button>
					{/if}
				</div>

				<div class="rounded-2xl border border-[#F2CF6B] bg-bg-yellow-tint/55 p-3.5">
					<div class="inline-flex items-center gap-1.5 text-xs font-bold text-brand-yellow-text">
						<Flame class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						<span>Bước 3 · Đồng bộ Lịch FSRS</span>
					</div>
					<p class="mt-1 text-xs text-text-secondary">
						Mọi lượt chấm điểm tại đây đều cập nhật trực tiếp Độ bền trí nhớ (Stability) trong chu
						trình <strong class="text-text-primary">15 Phút Chống Quên</strong> hằng ngày.
					</p>
					<a
						href={resolve('/study')}
						class="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-3 py-1.5 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
					>
						<Flame class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
						<span>Bắt đầu phiên ôn FSRS</span>
					</a>
				</div>
			</div>
		{/if}
	</section>
{/if}
