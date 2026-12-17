// Disable SSR globally so client-side Svelte 5 rune singletons and Dexie IndexedDB
// never share state across server requests on Vercel/Node SSR adapters.
export const ssr = false;
