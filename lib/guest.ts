/**
 * Saving without an account. Signed out, bookmarks are kept in this browser
 * (extension storage) and nowhere else. After signing in, the background
 * worker uploads them to the account and removes each one here as it lands,
 * so nothing is ever kept in both places. Signed in, nothing is stored here.
 */
import type {Linkvite} from '@linkvite/js';
import type {ClientMetadata} from './page';

export type GuestSave = {
	id: string;
	url: string;
	title: string;
	description: string;
	/** Comma-separated, as the API stores them. */
	tags: string;
	cover: string;
	favicon: string;
	starred: boolean;
	/** ms since epoch */
	savedAt: number;
	/** What the page itself said when it was saved (sent as client_metadata). */
	page?: ClientMetadata | null;
};

/** Extension storage holds about 10 MB; this stays far below it. */
export const GUEST_LIMIT = 500;

export const guestItem = storage.defineItem<GuestSave[]>('local:guest', {
	fallback: [],
});

export type UploadState = {
	running: boolean;
	done: number;
	total: number;
	/** already in the account, so only removed here */
	skipped: number;
	/** why it stopped early, if it did */
	error?: string;
};

export const uploadItem = storage.defineItem<UploadState | null>(
	'local:guest-upload',
	{fallback: null},
);

/** Same page, whatever the fragment or a trailing slash. */
export function sameUrl(a: string, b: string) {
	const norm = (u: string) => u.replace(/#.*$/, '').replace(/\/$/, '');
	return norm(a) === norm(b);
}

export async function guestSaves(): Promise<GuestSave[]> {
	return guestItem.getValue();
}

/** Add or replace (same URL). Newest first. */
export async function saveGuest(
	s: Omit<GuestSave, 'id' | 'savedAt'>,
): Promise<GuestSave> {
	const all = await guestSaves();
	const old = all.find((g) => sameUrl(g.url, s.url));
	if (!old && all.length >= GUEST_LIMIT)
		throw new Error(
			`This browser can hold ${GUEST_LIMIT} links without an account. Sign in to keep saving.`,
		);
	const next: GuestSave = {
		...s,
		id: old?.id ?? crypto.randomUUID(),
		savedAt: old?.savedAt ?? Date.now(),
	};
	await guestItem.setValue([next, ...all.filter((g) => g.id !== next.id)]);
	return next;
}

export async function removeGuest(id: string) {
	await guestItem.setValue((await guestSaves()).filter((g) => g.id !== id));
}

export async function clearGuest() {
	await guestItem.setValue([]);
	await uploadItem.setValue(null);
}

/** For "lv <query>" while signed out: every word must appear somewhere. */
export function searchGuest(all: GuestSave[], q: string, limit = 8) {
	const words = q.toLowerCase().split(/\s+/).filter(Boolean);
	if (!words.length) return [];
	return all
		.filter((g) => {
			const hay =
				`${g.title} ${g.url} ${g.tags} ${g.description}`.toLowerCase();
			return words.every((w) => hay.includes(w));
		})
		.slice(0, limit);
}

/**
 * POST /bookmarks body: the page's own metadata goes as client_metadata, and
 * title/description/cover only where the user changed them.
 */
export function guestBody(g: GuestSave, collection?: string) {
	const page = g.page;
	const edited = (v: string, fromPage?: string) =>
		page && v === (fromPage ?? '') ? undefined : v || undefined;
	return {
		url: g.url,
		title: edited(g.title, page?.title),
		description: edited(g.description, page?.description),
		cover: edited(g.cover, page?.image),
		tags: g.tags,
		starred: g.starred,
		collection,
		...(page ? {client_metadata: page} : {}),
	};
}

let uploading: Promise<UploadState> | null = null;

/**
 * Move every local save into the account, oldest first so they keep their
 * order. Each one leaves local storage the moment the server has it; a
 * failure stops the run and leaves the rest here to try again. Background
 * worker only: the popup closes too easily to own this.
 */
export function uploadGuest(
	lv: Linkvite,
	collection?: string,
): Promise<UploadState> {
	uploading ??= run(lv, collection).finally(() => {
		uploading = null;
	});
	return uploading;
}

async function run(lv: Linkvite, collection?: string): Promise<UploadState> {
	const queue = [...(await guestSaves())].reverse();
	const state: UploadState = {
		running: true,
		done: 0,
		total: queue.length,
		skipped: 0,
	};
	await uploadItem.setValue(state);
	for (const g of queue) {
		try {
			const ex = await lv.bookmarks
				.exists({url: g.url})
				.catch(() => ({exists: false}));
			if (ex.exists) state.skipped++;
			else
				await lv.bookmarks.create(
					// client_metadata isn't in @linkvite/js 4.0's types yet
					guestBody(g, collection) as Parameters<typeof lv.bookmarks.create>[0],
				);
			await removeGuest(g.id);
			state.done++;
			await uploadItem.setValue({...state});
		} catch (err) {
			state.error = err instanceof Error ? err.message : String(err);
			break;
		}
	}
	state.running = false;
	await uploadItem.setValue({...state});
	return state;
}
