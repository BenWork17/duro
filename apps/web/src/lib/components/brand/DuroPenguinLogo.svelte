<script lang="ts">
	interface Props {
		size?: number;
		class?: string;
	}

	let { size = 40, class: className = '' }: Props = $props();
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	width={size}
	height={size}
	viewBox="0 0 64 64"
	fill="none"
	data-testid="duro-penguin-logo"
	aria-hidden="true"
	class={className}
>
	<!-- Warm Honey-Yellow Badge Base (#F5B800) -->
	<rect x="1" y="1" width="62" height="62" rx="16" fill="#F5B800" />
	<path
		d="M17 3H47C54.2 3 60 8.8 60 16V19C53 12.5 43 9.5 32 9.5C21 9.5 11 12.5 4 19V16C4 8.8 9.8 3 17 3Z"
		fill="#FACC15"
		fill-opacity="0.45"
	/>

	<!-- Japanese Scholar Hachimaki Ribbon Knot Tails -->
	<path
		d="M47 19.4L55.8 15.6L54.2 19.9L47.6 21.5Z"
		fill="#FFFDF7"
		stroke="#1C1917"
		stroke-width="1.25"
		stroke-linejoin="round"
	/>
	<path
		d="M47.6 21.3L56.4 22.1L53.4 25.3L47 23.1Z"
		fill="#FFFDF7"
		stroke="#1C1917"
		stroke-width="1.25"
		stroke-linejoin="round"
	/>

	<!-- Chubby Scholar Penguin Head Silhouette (Espresso Ink #1C1917) -->
	<path
		d="M13 62C10.5 55.2 9.8 46.8 10.6 38.5C11.8 21.8 18.8 10.8 32 10.8C45.2 10.8 52.2 21.8 53.4 38.5C54.2 46.8 53.5 55.2 51 62H13Z"
		fill="#1C1917"
	/>
	<path
		d="M20.5 15.6C23.9 13.3 27.8 12.3 32 12.3C36.2 12.3 40.1 13.3 43.5 15.6C39.8 14.4 36 13.9 32 13.9C28 13.9 24.2 14.4 20.5 15.6Z"
		fill="#44403C"
	/>

	<!-- Heart-Shaped Warm Cream Face Mask (#FFFDF7) -->
	<path
		d="M18.2 62C15.3 55.2 14.6 47.2 15.4 39.8C16.3 31.4 19.8 25 24.9 25C28.5 25 30.6 28 32 30.8C33.4 28 35.5 25 39.1 25C44.2 25 47.7 31.4 48.6 39.8C49.4 47.2 48.7 55.2 45.8 62H18.2Z"
		fill="#FFFDF7"
	/>

	<!-- Scholar Hachimaki Forehead Band (#FFFDF7 + Tied Knot + Golden Hinomaru Dot) -->
	<path
		d="M15.4 20.1C20.7 17.7 26.3 16.7 32 16.7C37.7 16.7 43.3 17.7 48.6 20.1L49.5 23.4C43.9 21.2 38 20.2 32 20.2C26 20.2 20.1 21.2 14.5 23.4L15.4 20.1Z"
		fill="#FFFDF7"
		stroke="#1C1917"
		stroke-width="1.1"
		stroke-linejoin="round"
	/>
	<circle cx="48.5" cy="21.4" r="2.1" fill="#FFFDF7" stroke="#1C1917" stroke-width="1.15" />
	<circle cx="32" cy="18.45" r="2.05" fill="#F59E0B" />

	<!-- Soft Sakura Rosy Cheeks -->
	<ellipse cx="19.4" cy="41.4" rx="3.4" ry="2.1" fill="#F472B6" fill-opacity="0.42" />
	<ellipse cx="44.6" cy="41.4" rx="3.4" ry="2.1" fill="#F472B6" fill-opacity="0.42" />

	<!-- Sparkling Round Penguin Eyes -->
	<circle cx="23.8" cy="35.3" r="3.75" fill="#1C1917" />
	<circle cx="25.05" cy="33.95" r="1.38" fill="#FFFFFF" />
	<circle cx="22.75" cy="36.6" r="0.62" fill="#FFFFFF" />

	<circle cx="40.2" cy="35.3" r="3.75" fill="#1C1917" />
	<circle cx="41.45" cy="33.95" r="1.38" fill="#FFFFFF" />
	<circle cx="39.15" cy="36.6" r="0.62" fill="#FFFFFF" />

	<!-- Rounded Triangular Penguin Beak (#F59E0B / #F5B800) -->
	<path
		d="M32 37.9C35.3 37.9 38.5 39.7 38.5 41.9C38.5 44.2 34.9 47.5 32 47.5C29.1 47.5 25.5 44.2 25.5 41.9C25.5 39.7 28.7 37.9 32 37.9Z"
		fill="#F59E0B"
		stroke="#B45309"
		stroke-width="1"
		stroke-linejoin="round"
	/>
	<path
		d="M27.5 41.2C28.9 39.6 30.5 38.9 32 38.9C33.5 38.9 35.1 39.6 36.5 41.2C35 42 33.5 42.3 32 42.3C30.5 42.3 29 42 27.5 41.2Z"
		fill="#FACC15"
	/>

	<!-- Subtle Framing Honey Border (#D99B00) -->
	<rect x="1" y="1" width="62" height="62" rx="16" stroke="#D99B00" stroke-width="2" />
</svg>
