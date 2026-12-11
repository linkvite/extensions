import {CloudUpload, Globe, TriangleAlert, X} from 'lucide-react';
import {useEffect, useState} from 'react';
import {toast} from 'sonner';
import {
	clearGuest,
	GUEST_LIMIT,
	type GuestSave,
	removeGuest,
	sameUrl,
	saveGuest,
} from '@/lib/guest';
import {send} from '@/lib/messages';
import {
	activeTab,
	clientMetadata,
	isChallengeTitle,
	isSavable,
	pageInfo,
} from '@/lib/page';
import {BookmarkForm, type Draft, emptyDraft} from './bookmark-form';
import {errorMessage, useGuestSaves, useGuestUpload} from './hooks';
import {Button, Center, Spinner, TabLink} from './ui';

const links = (n: number) => `${n} ${n === 1 ? 'link' : 'links'}`;

const toDraft = (g: GuestSave): Draft =>
	emptyDraft({
		url: g.url,
		title: g.title,
		description: g.description,
		tags: g.tags,
		cover: g.cover,
		favicon: g.favicon,
		starred: g.starred,
		page: g.page,
	});

/* ---------------------------------------------------------------- signed out -- */

type Target =
	| {kind: 'loading'}
	| {kind: 'unsupported'}
	| {kind: 'ready'; draft: Draft};

/**
 * The popup without an account: save the page (or a link from the context
 * menu) into this browser, with a standing warning that it lives nowhere
 * else until they sign in.
 */
export function GuestPage({
	link,
	tabId,
	onSignIn,
}: {
	/** context menu "Save link": a link on the page, not the page itself */
	link?: {url: string; text: string};
	tabId?: number;
	onSignIn: () => void;
}) {
	const saves = useGuestSaves();
	const [target, setTarget] = useState<Target>({kind: 'loading'});
	const [busy, setBusy] = useState(false);
	const linkUrl = link?.url;
	const linkText = link?.text;

	useEffect(() => {
		let off = false;
		(async () => {
			if (linkUrl !== undefined) {
				setTarget(
					isSavable(linkUrl)
						? {
								kind: 'ready',
								draft: emptyDraft({url: linkUrl, title: linkText || linkUrl}),
							}
						: {kind: 'unsupported'},
				);
				return;
			}
			const tab = tabId
				? await browser.tabs.get(tabId).catch(() => undefined)
				: await activeTab();
			const url = tab?.url;
			if (!tab?.id || !url || !isSavable(url)) {
				if (!off) setTarget({kind: 'unsupported'});
				return;
			}
			let draft = emptyDraft({
				url,
				title: isChallengeTitle(tab.title ?? '') ? '' : (tab.title ?? ''),
				favicon: tab.favIconUrl ?? '',
			});
			// no account, so no server to fetch the page: read it from the tab
			const info = await pageInfo(tab.id);
			const page = clientMetadata(info);
			if (page)
				draft = {
					...draft,
					title: page.title || draft.title,
					description: page.description,
					cover: page.image,
					favicon: page.favicon || draft.favicon,
					page: {...page, title: page.title || draft.title},
				};
			if (!off) setTarget({kind: 'ready', draft});
		})();
		return () => {
			off = true;
		};
	}, [linkUrl, linkText, tabId]);

	if (!saves || target.kind === 'loading') {
		return (
			<Center>
				<Spinner />
			</Center>
		);
	}

	const existing =
		target.kind === 'ready'
			? saves.find((g) => sameUrl(g.url, target.draft.url))
			: undefined;

	return (
		<>
			<header className="flex items-center gap-2 border-b border-line px-4 py-3">
				<img src="/icon/32.png" alt="Linkvite" className="size-5 rounded" />
				<h1 className="flex-1 text-sm font-semibold">Save to Linkvite</h1>
				<Button size="sm" variant="outline" onClick={onSignIn}>
					Sign in
				</Button>
			</header>
			<main className="flex flex-1 flex-col gap-4 p-4">
				<div
					role="note"
					data-guest-warning
					className="flex gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs"
				>
					<TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-500" />
					<p>
						<span className="font-medium">
							You're not signed in, so links are saved in this browser only.
						</span>{' '}
						<span className="text-muted">
							Clearing browser data or removing the extension deletes them.{' '}
						</span>
						<button
							type="button"
							onClick={onSignIn}
							className="font-medium text-coral hover:underline"
						>
							Sign in to keep them
						</button>
						<span className="text-muted">
							; you can upload them all afterwards.
						</span>
					</p>
				</div>

				{target.kind === 'unsupported' ? (
					<div className="flex flex-col items-center gap-2 py-6 text-center">
						<Globe className="size-6 text-muted" />
						<p className="text-sm">Linkvite can't save this page.</p>
						<p className="text-xs text-muted">
							Only http and https pages can be saved.
						</p>
					</div>
				) : (
					<>
						<BookmarkForm
							draft={target.draft}
							onChange={(draft) => setTarget({kind: 'ready', draft})}
							hideCollection
						/>
						<div className="flex items-center gap-2">
							{existing ? (
								<span className="text-xs text-muted">
									Saved on this device.
								</span>
							) : null}
							<Button
								className="ml-auto"
								loading={busy}
								onClick={async () => {
									setBusy(true);
									const d = target.draft;
									try {
										await saveGuest({
											url: d.url,
											title: d.title || d.url,
											description: d.description,
											tags: d.tags,
											cover: d.cover,
											favicon: d.favicon,
											starred: d.starred,
											page: d.page,
										});
										toast.success(
											existing
												? 'Updated on this device'
												: 'Saved on this device',
										);
									} catch (err) {
										toast.error(errorMessage(err));
									} finally {
										setBusy(false);
									}
								}}
							>
								{existing ? 'Update' : 'Save on this device'}
							</Button>
						</div>
					</>
				)}

				{saves.length ? (
					<section aria-label="Saved on this device">
						<h2 className="mb-1.5 flex items-baseline gap-2 text-xs font-medium text-muted">
							On this device
							<span>
								{saves.length} of {GUEST_LIMIT}
							</span>
						</h2>
						<GuestList
							saves={saves}
							onPick={
								target.kind === 'ready' && !link
									? undefined
									: (g) => setTarget({kind: 'ready', draft: toDraft(g)})
							}
						/>
					</section>
				) : null}
			</main>
		</>
	);
}

function GuestList({
	saves,
	onPick,
}: {
	saves: GuestSave[];
	/** edit one in the form above (when the form isn't busy with a page) */
	onPick?: (g: GuestSave) => void;
}) {
	return (
		<ul
			data-guest-list
			className="max-h-48 divide-y divide-line overflow-y-auto rounded-lg border border-line"
		>
			{saves.map((g) => (
				<li key={g.id} className="flex items-center gap-2 px-3 py-2">
					{g.favicon ? (
						<img src={g.favicon} alt="" className="size-4 shrink-0" />
					) : (
						<Globe className="size-4 shrink-0 text-muted" />
					)}
					<span className="min-w-0 flex-1">
						<TabLink
							href={g.url}
							className="block truncate text-sm hover:underline"
						>
							{g.title || g.url}
						</TabLink>
						<span className="block truncate text-xs text-muted">{g.url}</span>
					</span>
					{onPick ? (
						<button
							type="button"
							onClick={() => onPick(g)}
							className="shrink-0 rounded-md px-1.5 py-1 text-xs text-muted hover:bg-surface hover:text-foreground"
						>
							Edit
						</button>
					) : null}
					<button
						type="button"
						aria-label={`Remove ${g.title || g.url}`}
						onClick={() => void removeGuest(g.id)}
						className="shrink-0 rounded-md p-1 text-muted hover:bg-surface hover:text-foreground"
					>
						<X className="size-3.5" />
					</button>
				</li>
			))}
		</ul>
	);
}

/* ----------------------------------------------------------------- signed in -- */

/**
 * After signing in with links still in this browser: offer to move them into
 * the account. The background worker does the upload, so closing the popup
 * doesn't stop it; anything that fails stays here for another try.
 */
export function GuestUpload() {
	const saves = useGuestSaves();
	const up = useGuestUpload();
	const [confirm, setConfirm] = useState(false);
	if (!saves?.length) return null;
	const running = !!up?.running;
	return (
		<section
			data-guest-upload
			aria-label="Links saved before you signed in"
			className="flex flex-col gap-2.5 border-b border-line bg-surface px-4 py-3"
		>
			<p className="text-xs">
				<span className="font-medium">
					{links(saves.length)} saved in this browser before you signed in.
				</span>{' '}
				<span className="text-muted">
					{running
						? `Uploading ${up.done + 1} of ${up.total}…`
						: 'They aren’t in your account until you upload them.'}
				</span>
			</p>
			{up?.error && !running ? (
				<p className="text-xs text-red-400">
					Stopped after {up.done} of {up.total}: {up.error}. The rest are still
					here.
				</p>
			) : null}
			{running ? (
				<div className="h-1 overflow-hidden rounded-full bg-line">
					<div
						className="h-full rounded-full bg-coral transition-[width]"
						style={{width: `${(up.done / Math.max(1, up.total)) * 100}%`}}
					/>
				</div>
			) : confirm ? (
				<div className="flex items-center gap-2 text-xs">
					<span className="flex-1 text-muted">
						Delete {links(saves.length)} from this browser? This can't be
						undone.
					</span>
					<Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
						Keep
					</Button>
					<Button
						size="sm"
						variant="danger"
						onClick={async () => {
							await clearGuest();
							setConfirm(false);
						}}
					>
						Delete
					</Button>
				</div>
			) : (
				<div className="flex items-center gap-2">
					<Button
						size="sm"
						onClick={async () => {
							try {
								const r = await send({type: 'guest:upload'});
								if (r.error) return;
								const added = r.done - r.skipped;
								toast.success(
									r.skipped
										? `Uploaded ${links(added)}; ${r.skipped} already in your Linkvite`
										: `Uploaded ${links(added)}`,
								);
							} catch (err) {
								toast.error(errorMessage(err));
							}
						}}
					>
						<CloudUpload className="size-3.5" />
						{up?.error ? 'Try again' : `Upload ${links(saves.length)}`}
					</Button>
					<Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
						Discard
					</Button>
				</div>
			)}
		</section>
	);
}
