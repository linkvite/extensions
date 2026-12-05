/** What a page says about itself (its <head> metadata). */
export type PageInfo = {
	url: string;
	title: string;
	description: string;
	image: string;
	favicon: string;
	/** The page's HTML without scripts and styles, for reader mode ('' if too big). */
	html: string;
};

/** Runs in the page (scripting.executeScript): read title, description, image, icon. */
function readPage(): PageInfo {
	const meta = (...keys: string[]) => {
		for (const k of keys) {
			const el = document.querySelector<HTMLMetaElement>(
				`meta[property="${k}"], meta[name="${k}"]`,
			);
			if (el?.content) return el.content.trim();
		}
		return '';
	};
	const abs = (u: string) => {
		try {
			return u ? new URL(u, document.baseURI).href : '';
		} catch {
			return '';
		}
	};
	const icon = document.querySelector<HTMLLinkElement>(
		'link[rel~="icon"], link[rel="apple-touch-icon"]',
	);
	// What the user is looking at, for the server's reader view: sites that
	// block servers (Medium, Cloudflare challenges) stay readable. Scripts,
	// styles and embeds are dropped (readability ignores them anyway).
	// Limits are inlined: this function is serialized into the page.
	let html = '';
	try {
		const root = document.documentElement.cloneNode(true) as HTMLElement;
		for (const el of root.querySelectorAll(
			'script, style, noscript, template, iframe, svg, canvas, link[rel="stylesheet"], link[rel="preload"], link[rel="modulepreload"]',
		))
			el.remove();
		html = `<!doctype html>${root.outerHTML}`;
		if (html.length > 2_000_000) html = '';
	} catch {
		html = '';
	}
	return {
		html,
		url: location.href,
		title:
			meta('og:title', 'twitter:title') || document.title || location.hostname,
		description: meta('og:description', 'twitter:description', 'description'),
		image: abs(meta('og:image', 'og:image:url', 'twitter:image')),
		favicon: abs(icon?.getAttribute('href') ?? '/favicon.ico'),
	};
}

/**
 * Titles of bot checks, block and error pages, which must never be saved as
 * a bookmark's metadata. Same list as the server (cultus
 * pkg/parser/clientmeta.go): keep them in sync.
 */
const CHALLENGE_PHRASES = [
	'just a moment',
	'attention required',
	'access denied',
	'access to this page has been denied',
	'verify you are human',
	'verifying you are human',
	'are you a robot',
	'are you human',
	'checking your browser',
	'checking if the site connection is secure',
	'one more step',
	'security check',
	'ddos-guard',
	'sucuri website firewall',
	'request blocked',
	'bot verification',
	'403 forbidden',
	'404 not found',
	'page not found',
	'500 internal server error',
	'502 bad gateway',
	'503 service unavailable',
	'service unavailable',
	'too many requests',
	'error 1020',
];
/** Junk only as the whole title ("Forbidden Planet" is a film). */
const CHALLENGE_TITLES = [
	'forbidden',
	'not found',
	'please wait',
	'captcha',
	'error',
	'blocked',
	'unauthorized',
	'denied',
	'loading',
	'redirecting',
];

export function isChallengeTitle(title: string): boolean {
	const t = title
		.trim()
		.toLowerCase()
		.replace(/[.… !]+$/, '');
	if (!t) return false;
	if (CHALLENGE_TITLES.includes(t)) return true;
	// the phrase, then the end or anything but a letter/digit ("Just a
	// moment...", "Attention Required! | Cloudflare")
	return CHALLENGE_PHRASES.some(
		(p) => t.startsWith(p) && !/[\p{L}\p{N}]/u.test(t.charAt(p.length)),
	);
}

/**
 * The page's metadata as Linkvite's API takes it (`client_metadata` on
 * POST /bookmarks): read from the live tab, so it's what the user sees even
 * where the server is blocked. Null for a challenge page or nothing useful.
 */
export function clientMetadata(info: PageInfo | null) {
	if (!info || isChallengeTitle(info.title)) return null;
	const title =
		info.title === info.url || info.title === new URL(info.url).hostname
			? ''
			: info.title;
	if (!title && !info.description && !info.image) return null;
	return {
		title,
		description: info.description,
		image: info.image,
		favicon: info.favicon,
		source: 'dom' as const,
	};
}

export type ClientMetadata = NonNullable<ReturnType<typeof clientMetadata>>;

/** The tab's own metadata, or null where scripts can't run (browser pages, stores, PDFs). */
export async function pageInfo(tabId: number): Promise<PageInfo | null> {
	try {
		const [res] = await browser.scripting.executeScript({
			target: {tabId},
			func: readPage,
		});
		return (res?.result as PageInfo | undefined) ?? null;
	} catch {
		return null;
	}
}

export async function activeTab(): Promise<Browser.tabs.Tab | undefined> {
	const [tab] = await browser.tabs.query({active: true, currentWindow: true});
	return tab;
}

export const isSavable = (url?: string) => !!url && /^https?:\/\//i.test(url);
