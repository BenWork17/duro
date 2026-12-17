<script lang="ts">
	import { browser } from '$app/environment';
	import { base } from '$app/paths';
	import { page } from '$app/state';
	import { stripBasePath } from '$components/shell/HybridAppShell.svelte';
	import { uiPrefs } from '$runes/ui-prefs.svelte';

	interface SakuraPetal {
		x: number;
		y: number;
		size: number;
		color: string;
		alpha: number;
		speedY: number;
		driftX: number;
		swayAmp: number;
		swayFreq: number;
		swayPhase: number;
		rotZ: number;
		rotZSpeed: number;
		tiltPhase: number;
		tiltSpeed: number;
	}

	const SAKURA_PALETTE = ['#FBCFE8', '#F9A8D4', '#FCE7F3'] as const;

	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let prefersReducedMotion = $state(false);

	const currentPath = $derived(stripBasePath(page.url.pathname, base));
	const isDistractionFreeStudio = $derived(
		currentPath === '/jlpt' ||
			currentPath.startsWith('/jlpt/') ||
			currentPath === '/kanji-studio' ||
			currentPath.startsWith('/kanji-studio/')
	);
	const isEffectivelyActive = $derived(
		uiPrefs.sakuraEnabled && !prefersReducedMotion && !isDistractionFreeStudio
	);

	$effect(() => {
		if (!browser || typeof window.matchMedia !== 'function') return;
		const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
		prefersReducedMotion = mq.matches;
		const onChange = (e: MediaQueryListEvent) => {
			prefersReducedMotion = e.matches;
		};
		mq.addEventListener?.('change', onChange);
		return () => {
			mq.removeEventListener?.('change', onChange);
		};
	});

	function createPetal(width: number, height: number, scatterVertically: boolean): SakuraPetal {
		const size = 8.5 + Math.random() * 6.5;
		return {
			x: Math.random() * Math.max(width, 320),
			y: scatterVertically ? Math.random() * Math.max(height, 480) : -size * 2 - Math.random() * 60,
			size,
			color: SAKURA_PALETTE[Math.floor(Math.random() * SAKURA_PALETTE.length)] ?? '#FBCFE8',
			alpha: 0.27 + Math.random() * 0.18,
			speedY: 0.42 + Math.random() * 0.48,
			driftX: 0.18 + Math.random() * 0.36,
			swayAmp: 0.35 + Math.random() * 0.65,
			swayFreq: 0.011 + Math.random() * 0.014,
			swayPhase: Math.random() * Math.PI * 2,
			rotZ: Math.random() * Math.PI * 2,
			rotZSpeed: (Math.random() - 0.5) * 0.018,
			tiltPhase: Math.random() * Math.PI * 2,
			tiltSpeed: 0.016 + Math.random() * 0.022
		};
	}

	function drawSakuraPetalShape(ctx: CanvasRenderingContext2D, petal: SakuraPetal): void {
		const s = petal.size;
		const tiltScaleY = 0.38 + 0.62 * Math.abs(Math.cos(petal.tiltPhase));
		const tiltSkewX = 0.22 * Math.sin(petal.tiltPhase);

		ctx.save();
		ctx.translate(petal.x, petal.y);
		ctx.rotate(petal.rotZ);
		ctx.transform(1, 0, tiltSkewX, tiltScaleY, 0, 0);

		ctx.globalAlpha = petal.alpha;
		ctx.fillStyle = petal.color;

		ctx.beginPath();
		ctx.moveTo(0, s);
		ctx.bezierCurveTo(s * 0.78, s * 0.5, s * 0.92, -s * 0.42, s * 0.28, -s * 0.96);
		ctx.quadraticCurveTo(s * 0.12, -s * 1.02, 0, -s * 0.72);
		ctx.quadraticCurveTo(-s * 0.12, -s * 1.02, -s * 0.28, -s * 0.96);
		ctx.bezierCurveTo(-s * 0.92, -s * 0.42, -s * 0.78, s * 0.5, 0, s);
		ctx.closePath();
		ctx.fill();

		ctx.globalAlpha = petal.alpha * 0.45;
		ctx.strokeStyle = '#F472B6';
		ctx.lineWidth = 0.65;
		ctx.beginPath();
		ctx.moveTo(0, s * 0.62);
		ctx.quadraticCurveTo(s * 0.05, 0, 0, -s * 0.45);
		ctx.stroke();

		ctx.restore();
	}

	$effect(() => {
		if (!browser || !canvasEl) return;
		const enabled = isEffectivelyActive;
		const canvas = canvasEl;
		const ctx = canvas.getContext('2d', { alpha: true });
		if (!ctx) return;

		let rafId: number | null = null;
		let viewportW = Math.max(window.innerWidth, 1);
		let viewportH = Math.max(window.innerHeight, 1);
		let dpr = Math.min(window.devicePixelRatio || 1, 2);
		let petals: SakuraPetal[] = [];
		let lastTs = 0;

		const syncCanvasSize = () => {
			viewportW = Math.max(window.innerWidth, 1);
			viewportH = Math.max(window.innerHeight, 1);
			dpr = Math.min(window.devicePixelRatio || 1, 2);
			canvas.width = Math.round(viewportW * dpr);
			canvas.height = Math.round(viewportH * dpr);
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		};

		const clearCanvas = () => {
			ctx.save();
			ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			ctx.restore();
		};

		const stopLoopAndClear = () => {
			if (rafId !== null) {
				window.cancelAnimationFrame(rafId);
				rafId = null;
			}
			lastTs = 0;
			clearCanvas();
		};

		if (!enabled) {
			syncCanvasSize();
			stopLoopAndClear();
			return;
		}

		syncCanvasSize();
		const targetCount = viewportW < 640 ? 18 : 20;
		petals = Array.from({ length: targetCount }, () => createPetal(viewportW, viewportH, true));

		const renderFrame = (dtFactor: number) => {
			clearCanvas();
			for (let i = 0; i < petals.length; i += 1) {
				const p = petals[i];
				if (!p) continue;
				if (dtFactor > 0) {
					p.swayPhase += p.swayFreq * dtFactor;
					p.tiltPhase += p.tiltSpeed * dtFactor;
					p.rotZ += p.rotZSpeed * dtFactor;
					p.y += p.speedY * dtFactor;
					p.x += (p.driftX + Math.sin(p.swayPhase) * p.swayAmp) * dtFactor;

					const margin = p.size * 2.4;
					if (p.y > viewportH + margin) {
						p.y = -margin;
						p.x = Math.random() * viewportW;
					} else if (p.x > viewportW + margin) {
						p.x = -margin;
					} else if (p.x < -margin) {
						p.x = viewportW + margin;
					}
				}
				drawSakuraPetalShape(ctx, p);
			}
		};

		const tick = (ts: number) => {
			if (!isEffectivelyActive || document.hidden) {
				stopLoopAndClear();
				return;
			}
			const elapsedMs = lastTs > 0 ? Math.min(34, Math.max(8, ts - lastTs)) : 16.67;
			lastTs = ts;
			renderFrame(elapsedMs / 16.67);
			rafId = window.requestAnimationFrame(tick);
		};

		const startIfVisible = () => {
			if (!isEffectivelyActive || document.hidden) {
				stopLoopAndClear();
				return;
			}
			if (rafId === null) {
				renderFrame(0);
				rafId = window.requestAnimationFrame(tick);
			}
		};

		const handleVisibilityChange = () => {
			if (document.hidden) {
				stopLoopAndClear();
			} else {
				startIfVisible();
			}
		};

		const handleResize = () => {
			syncCanvasSize();
			if (!isEffectivelyActive || document.hidden) {
				stopLoopAndClear();
			} else {
				renderFrame(0);
			}
		};

		startIfVisible();
		document.addEventListener('visibilitychange', handleVisibilityChange);
		window.addEventListener('resize', handleResize, { passive: true });

		return () => {
			document.removeEventListener('visibilitychange', handleVisibilityChange);
			window.removeEventListener('resize', handleResize);
			stopLoopAndClear();
		};
	});
</script>

<div
	data-testid="sakura-falling-background"
	data-sakura-enabled={isEffectivelyActive ? 'true' : 'false'}
	aria-hidden="true"
	class="no-print pointer-events-none fixed inset-0 z-0 overflow-hidden print:hidden {isEffectivelyActive
		? ''
		: 'hidden'}"
>
	<canvas bind:this={canvasEl} data-testid="sakura-canvas" class="block h-full w-full"></canvas>
</div>
