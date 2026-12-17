<script lang="ts">
	import {
		commitByodImport,
		detectFullStudyBackupMeta,
		exportStudyBackupJson,
		MAX_BYOD_FILE_BYTES,
		MAX_BYOD_ROWS,
		MAX_BYOD_TEXTAREA_BYTES,
		parseByodCsvText,
		parseByodJsonText,
		restoreFullStudyBackupJson,
		serializeCardsToCsv,
		type ParsedByodRow
	} from '$db/csv-import-export';
	import { SYSTEM_DEFAULT_FOLDER_ID, type SrsCard, type StudyFolder } from '$db/duro-db';
	import {
		CheckCircle2,
		Download,
		FileSpreadsheet,
		FileUp,
		Package,
		Upload,
		X
	} from '@lucide/svelte';

	interface Props {
		open: boolean;
		folders: StudyFolder[];
		cardsForExport: SrsCard[];
		defaultFolderId?: string;
		onClose: () => void;
	}

	let {
		open,
		folders,
		cardsForExport,
		defaultFolderId = SYSTEM_DEFAULT_FOLDER_ID,
		onClose
	}: Props = $props();

	const SAMPLE_CSV = `Từ vựng,Kana,Hán Việt,Nghĩa tiếng Việt,JLPT,Câu ví dụ,Dịch ví dụ
学校,がっこう,,Trường học,N5,[学校]{がっこう}へ[行]{い}きます。,Tôi đi đến trường.
精算,せいさん,TINH TOÁN,Quyết toán chi phí,N3,[運賃]{うんちん}を[精算]{せいさん}する。,Quyết toán tiền vé tàu.
〜ながら,ながら,,Vừa làm A vừa làm B,N4,[音楽]{おんがく}を[聞]{き}きながら[勉強]{べんきょう}する。,Vừa nghe nhạc vừa học bài.`;

	let activeMode = $state<'import' | 'export'>('import');
	let formatKind = $state<'csv' | 'json'>('csv');
	let targetFolderId = $state(SYSTEM_DEFAULT_FOLDER_ID);
	let rawInputText = $state(SAMPLE_CSV);
	let uploadedLargeText = $state<string | null>(null);
	let uploadedLargeFileLabel = $state<string | null>(null);
	let statusBanner = $state<string | null>(null);
	let errorBanner = $state<string | null>(null);
	let importing = $state(false);

	$effect(() => {
		if (defaultFolderId) {
			targetFolderId = defaultFolderId;
		}
	});

	const effectiveInputText = $derived(uploadedLargeText ?? rawInputText);

	const fullBackupMeta = $derived(detectFullStudyBackupMeta(effectiveInputText));

	const parsedPreviewResult = $derived.by<{ rows: ParsedByodRow[]; truncatedCount: number }>(() => {
		const trimmed = effectiveInputText.trim();
		if (!trimmed) return { rows: [], truncatedCount: 0 };
		try {
			if (formatKind === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
				return { rows: parseByodJsonText(trimmed), truncatedCount: 0 };
			}
			const csvReport = parseByodCsvText(trimmed);
			return { rows: csvReport.rows, truncatedCount: csvReport.truncatedCount ?? 0 };
		} catch {
			return { rows: [], truncatedCount: 0 };
		}
	});

	const previewRows = $derived(parsedPreviewResult.rows);

	async function handleFileUpload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;

		if (file.size > MAX_BYOD_FILE_BYTES) {
			errorBanner = `Tệp "${file.name}" vượt quá giới hạn an toàn 5 MB (${(file.size / (1024 * 1024)).toFixed(2)} MB). Vui lòng chia nhỏ tệp trước khi tải lên.`;
			statusBanner = null;
			input.value = '';
			return;
		}

		const text = await file.text();
		formatKind = file.name.toLowerCase().endsWith('.json') ? 'json' : 'csv';

		if (file.size > MAX_BYOD_TEXTAREA_BYTES || text.length > MAX_BYOD_TEXTAREA_BYTES) {
			uploadedLargeText = text;
			uploadedLargeFileLabel = `${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
		} else {
			uploadedLargeText = null;
			uploadedLargeFileLabel = null;
			rawInputText = text;
		}

		const backupInfo = detectFullStudyBackupMeta(text);
		if (backupInfo.isFullBackup) {
			statusBanner = `Đã nạp Bản sao lưu Toàn vẹn FSRS "${file.name}" (${backupInfo.folderCount} sổ tay · ${backupInfo.cardCount} thẻ).`;
		} else {
			const count =
				formatKind === 'json' || text.trim().startsWith('{') || text.trim().startsWith('[')
					? parseByodJsonText(text).length
					: parseByodCsvText(text).rows.length;
			statusBanner = `Đã nạp tệp "${file.name}" (${count} mục hợp lệ).`;
		}
		errorBanner = null;
	}

	async function handleCommitImport() {
		if (importing) return;
		const trimmed = effectiveInputText.replace(/^\uFEFF/, '').trim();
		if (!trimmed) {
			errorBanner = 'Vui lòng dán dữ liệu hoặc tải tệp CSV / TSV / JSON lên trước khi nhập.';
			return;
		}

		importing = true;
		errorBanner = null;
		try {
			if (trimmed.startsWith('{')) {
				const restored = await restoreFullStudyBackupJson(trimmed);
				if (restored !== null) {
					statusBanner = `Đã khôi phục nguyên vẹn 100% Bản sao lưu FSRS: ${restored.restoredCards} thẻ (bảo toàn Stability, Difficulty, Reps & Ghi chú) và ${restored.restoredFolders} Sổ tay 2 tầng!`;
					return;
				}
			}

			if (previewRows.length === 0) {
				errorBanner =
					'Không tìm thấy dòng hợp lệ (cần tối thiểu cột Từ tiếng Nhật và Nghĩa tiếng Việt).';
				return;
			}

			const res = await commitByodImport(previewRows, targetFolderId);
			const truncNote =
				parsedPreviewResult.truncatedCount > 0
					? ` (đã giới hạn tối đa ${MAX_BYOD_ROWS.toLocaleString('vi-VN')} dòng/lần)`
					: '';
			statusBanner = `Đã nhập thành công ${res.importedCount} mục vào Sổ tay FSRS${truncNote} (tự động bổ sung âm Hán Việt & phân loại)!`;
		} catch (err) {
			errorBanner = `Lỗi khi nhập/khôi phục dữ liệu: ${(err as Error).message}`;
		} finally {
			importing = false;
		}
	}

	function triggerDownload(filename: string, content: string, mime: string) {
		const blob = new Blob([content], { type: mime });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = filename;
		document.body.appendChild(a);
		a.click();
		a.remove();
		URL.revokeObjectURL(url);
	}

	function handleExportCsv() {
		const csv = serializeCardsToCsv(cardsForExport, true);
		triggerDownload(
			`duro-notebook-${new Date().toISOString().slice(0, 10)}.csv`,
			csv,
			'text/csv;charset=utf-8'
		);
		statusBanner = `Đã xuất ${cardsForExport.length} thẻ ra file CSV chuẩn UTF-8 (mở trực tiếp bằng Excel / Anki).`;
	}

	async function handleExportJson() {
		const json = await exportStudyBackupJson(
			defaultFolderId !== SYSTEM_DEFAULT_FOLDER_ID ? defaultFolderId : undefined
		);
		triggerDownload(
			`duro-study-backup-${new Date().toISOString().slice(0, 10)}.json`,
			json,
			'application/json;charset=utf-8'
		);
		statusBanner = 'Đã xuất bản sao lưu JSON đầy đủ Sổ tay & tiến độ FSRS!';
	}

	function handleWindowKeydown(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			onClose();
		}
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex items-center justify-center p-4"
	>
		<button
			type="button"
			onclick={onClose}
			aria-label="Đóng cửa sổ nhập xuất dữ liệu"
			class="fixed inset-0 bg-text-primary/35 backdrop-blur-[2px]"
		></button>
		<div
			role="dialog"
			aria-modal="true"
			aria-label="BYOD Nhập và Xuất dữ liệu Sổ tay CSV / JSON"
			class="relative z-10 max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border-default bg-bg-surface p-5 shadow-card-hover sm:p-6"
		>
			<div class="flex items-start justify-between gap-3 border-b border-border-default pb-4">
				<div>
					<span
						class="inline-flex items-center gap-1.5 rounded-full bg-bg-yellow-soft px-3 py-1 text-xs font-bold text-text-on-yellow"
					>
						<FileSpreadsheet class="h-3.5 w-3.5 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
						BYOD Open Data · Tự nhận diện cột Từ / Kana / Hán Việt / Nghĩa
					</span>
					<h2 class="mt-1.5 text-lg font-bold text-text-primary sm:text-xl">
						Nhập & Xuất Sổ tay Cá nhân (CSV · TSV · JSON Backup)
					</h2>
				</div>
				<button
					type="button"
					onclick={onClose}
					class="rounded-xl border border-border-default bg-bg-subtle p-2 text-text-secondary hover:bg-bg-yellow-tint hover:text-text-primary"
					aria-label="Đóng"
				>
					<X class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
				</button>
			</div>

			<div class="mt-4 flex gap-2">
				<button
					type="button"
					onclick={() => (activeMode = 'import')}
					class="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition {activeMode ===
					'import'
						? 'bg-brand-yellow text-text-on-yellow'
						: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
				>
					<Upload class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Nhập từ CSV / TSV / JSON
				</button>
				<button
					type="button"
					onclick={() => (activeMode = 'export')}
					class="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition {activeMode ===
					'export'
						? 'bg-brand-yellow text-text-on-yellow'
						: 'bg-bg-subtle text-text-secondary hover:text-text-primary'}"
				>
					<Download class="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
					Xuất CSV & Sao lưu JSON ({cardsForExport.length} thẻ)
				</button>
			</div>

			{#if statusBanner}
				<div class="mt-3 flex items-center gap-2 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-4 py-2.5 text-xs font-semibold text-text-on-yellow">
					<CheckCircle2 class="h-4 w-4 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
					<span>{statusBanner}</span>
				</div>
			{/if}
			{#if errorBanner}
				<div class="mt-3 rounded-xl bg-error-bg px-4 py-2.5 text-xs font-semibold text-error-fg">
					{errorBanner}
				</div>
			{/if}

			{#if activeMode === 'import'}
				<div class="mt-4 space-y-4">
					<div class="grid gap-3 sm:grid-cols-2">
						<label class="block">
							<span class="text-xs font-bold text-text-primary">Chọn Sổ tay đích:</span>
							<select
								bind:value={targetFolderId}
								disabled={fullBackupMeta.isFullBackup}
								class="mt-1 w-full rounded-xl border border-border-strong bg-bg-canvas px-3 py-2 text-sm font-medium text-text-primary disabled:opacity-60"
							>
								{#each folders as f (f.id)}
									<option value={f.id}>
										{f.parentFolderId ? `↳ ${f.name}` : f.name}
									</option>
								{/each}
							</select>
						</label>

						<label class="block">
							<span class="text-xs font-bold text-text-primary">
								Tải tệp lên (.csv, .tsv, .json · tối đa 5 MB):
							</span>
							<div class="mt-1 flex items-center gap-2">
								<input
									type="file"
									accept=".csv,.tsv,.txt,.json"
									onchange={handleFileUpload}
									class="w-full rounded-xl border border-dashed border-border-strong bg-bg-canvas px-3 py-1.5 text-xs text-text-secondary file:mr-2 file:rounded-lg file:border-0 file:bg-bg-yellow-soft file:px-2.5 file:py-1 file:text-xs file:font-bold file:text-text-on-yellow"
								/>
							</div>
						</label>
					</div>

					<div>
						<div class="flex items-center justify-between">
							<span class="text-xs font-bold text-text-primary">
								Hoặc dán trực tiếp bảng từ vựng Excel / Google Sheets / Anki:
							</span>
							<button
								type="button"
								onclick={() => {
									formatKind = 'csv';
									uploadedLargeText = null;
									uploadedLargeFileLabel = null;
									rawInputText = SAMPLE_CSV;
								}}
								class="text-xs font-semibold text-text-secondary underline hover:text-text-primary"
							>
								Nạp dữ liệu mẫu
							</button>
						</div>

						{#if uploadedLargeFileLabel}
							<div class="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-yellow bg-bg-yellow-tint px-3.5 py-2.5 text-xs font-semibold text-text-on-yellow">
								<span>
									Đang giữ tệp lớn <strong>{uploadedLargeFileLabel}</strong> trong bộ đệm an toàn
									(ẩn khỏi ô nhập để giao diện mượt 60fps).
								</span>
								<button
									type="button"
									onclick={() => {
										uploadedLargeText = null;
										uploadedLargeFileLabel = null;
									}}
									class="rounded-lg bg-bg-surface px-2.5 py-1 text-xs font-bold text-text-primary hover:bg-bg-yellow-soft"
								>
									Chuyển về ô dán văn bản
								</button>
							</div>
						{:else}
							<textarea
								rows="5"
								bind:value={rawInputText}
								class="mt-1.5 w-full rounded-xl border border-border-strong bg-bg-canvas p-3 font-mono text-xs text-text-primary focus:border-brand-yellow focus:outline-none"
							></textarea>
						{/if}
					</div>

					<!-- Auto-detected Column Preview -->
					<div class="rounded-xl border border-border-default bg-bg-canvas p-3">
						<div class="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-text-primary">
							{#if fullBackupMeta.isFullBackup}
								<span class="inline-flex items-center gap-1.5 rounded-lg bg-bg-yellow-soft px-2.5 py-1 text-text-on-yellow">
									<Package class="h-3.5 w-3.5 shrink-0 text-brand-yellow-text" strokeWidth={1.8} aria-hidden="true" />
									<span>Bản sao lưu Toàn vẹn FSRS: {fullBackupMeta.folderCount} sổ tay 2 tầng · {fullBackupMeta.cardCount} thẻ DSR</span>
								</span>
							{:else}
								<span>Xem trước nhận diện tự động ({previewRows.length} mục hợp lệ)</span>
							{/if}
							<span class="text-text-muted">
								{#if parsedPreviewResult.truncatedCount > 0}
									Đã cắt bớt {parsedPreviewResult.truncatedCount} dòng vượt trần {MAX_BYOD_ROWS.toLocaleString('vi-VN')}
								{:else}
									Tự điền Hán Việt nếu để trống
								{/if}
							</span>
						</div>

						{#if previewRows.length > 0}
							<div class="mt-2 max-h-44 overflow-x-auto">
								<table class="w-full text-left text-xs">
									<thead>
										<tr class="border-b border-border-default text-text-muted">
											<th class="py-1.5 pr-3">Loại</th>
											<th class="py-1.5 pr-3">Từ / Mẫu</th>
											<th class="py-1.5 pr-3">Kana</th>
											<th class="py-1.5 pr-3">Hán Việt</th>
											<th class="py-1.5">Nghĩa tiếng Việt</th>
										</tr>
									</thead>
									<tbody>
										{#each previewRows.slice(0, 8) as r, idx (`${idx}:${r.targetId}`)}
											<tr class="border-b border-border-default/60">
												<td class="py-1.5 pr-3 font-semibold uppercase text-text-muted">
													{r.targetType}
												</td>
												<td class="py-1.5 pr-3 font-jp font-bold text-text-primary">{r.headword}</td>
												<td class="py-1.5 pr-3 font-jp text-text-secondary">{r.reading || '—'}</td>
												<td class="py-1.5 pr-3 font-semibold text-text-primary">
													{r.sinoVi ?? '—'}
												</td>
												<td class="py-1.5 text-text-primary">{r.meaningVi}</td>
											</tr>
										{/each}
									</tbody>
								</table>
							</div>
						{/if}
					</div>

					<div class="flex justify-end gap-2">
						<button
							type="button"
							onclick={onClose}
							class="rounded-xl border border-border-default bg-bg-subtle px-4 py-2 text-xs font-semibold text-text-primary"
						>
							Đóng
						</button>
						<button
							type="button"
							disabled={importing || (previewRows.length === 0 && !fullBackupMeta.isFullBackup)}
							onclick={handleCommitImport}
							class="inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-5 py-2 text-xs font-bold text-text-on-yellow transition hover:bg-brand-yellow-hover disabled:opacity-50"
						>
							<FileUp class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							{#if fullBackupMeta.isFullBackup}
								Khôi phục Bản sao lưu FSRS ({fullBackupMeta.cardCount} thẻ)
							{:else}
								Nhập {previewRows.length} mục vào Sổ tay FSRS
							{/if}
						</button>
					</div>
				</div>
			{:else}
				<div class="mt-4 grid gap-3 sm:grid-cols-2">
					<div class="rounded-2xl border border-border-default bg-bg-canvas p-4">
						<h3 class="text-sm font-bold text-text-primary">Bảng tính CSV chuẩn UTF-8 (Excel / Anki)</h3>
						<p class="mt-1 text-xs text-text-secondary">
							Xuất đủ 9 cột (Từ, Kana, Hán Việt, Nghĩa, JLPT, Loại, Câu ví dụ, Dịch ví dụ, Tags) có
							UTF-8 BOM hiển thị trọn vẹn dấu tiếng Việt và chữ Nhật trong Excel.
						</p>
						<button
							type="button"
							onclick={handleExportCsv}
							class="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-yellow px-4 py-2 text-xs font-bold text-text-on-yellow hover:bg-brand-yellow-hover"
						>
							<Download class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							Tải xuống CSV ({cardsForExport.length} thẻ)
						</button>
					</div>

					<div class="rounded-2xl border border-border-default bg-bg-canvas p-4">
						<h3 class="text-sm font-bold text-text-primary">Bản sao lưu JSON Toàn vẹn FSRS</h3>
						<p class="mt-1 text-xs text-text-secondary">
							Bảo toàn toàn bộ cấu trúc Sổ tay 2 tầng cùng thông số Độ bền trí nhớ Stability,
							Difficulty và Ghi chú cá nhân để chuyển máy hoặc lưu trữ Offline.
						</p>
						<button
							type="button"
							onclick={handleExportJson}
							class="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-border-strong bg-bg-surface px-4 py-2 text-xs font-bold text-text-primary hover:bg-bg-yellow-tint"
						>
							<Download class="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
							Tải xuống JSON Backup
						</button>
					</div>
				</div>
			{/if}
		</div>
	</div>
{/if}
