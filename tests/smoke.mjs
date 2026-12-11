// End-to-end smoke test: loads the built Chrome extension (.output/chrome-mv3)
// in Chromium with the Linkvite API mocked, then saves without an account, signs
// in, uploads those saves, saves a page the way the context menu does, and opens
// the saved bookmark.
//
//   pnpm build && pnpm test
//
// PW_CHROMIUM_PATH points at a custom Chromium (otherwise Playwright's own).
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {chromium} from 'playwright';

// requests made by the extension's service worker go through context.route
process.env.PW_EXPERIMENTAL_SERVICE_WORKER_NETWORK_EVENTS = '1';

const ext = path.resolve('.output/chrome-mv3');
const API = 'https://api.linkvite.io';
const PAGE = 'https://example.test/article';

const user = {
	id: 'usr_1',
	name: 'Kay',
	username: 'kayode',
	email: 'k@example.com',
	avatar: '',
	account_type: 'pro',
};
const bookmark = {
	id: 'bmk_1',
	url: PAGE,
	title: 'An article',
	description: 'About things',
	tags: '',
	thumbnail: '',
	icon: '',
	starred: false,
	collection_id: null,
	created_at: new Date().toISOString(),
	updated_at: new Date().toISOString(),
};
const ok = (data) => ({
	status: 200,
	contentType: 'application/json',
	body: JSON.stringify({ok: true, message: 'ok', data}),
});

const calls = [];
const creates = [];
const existing = new Set();
let failAt = '';
const bodies = {};
const results = [];
async function step(name, fn) {
	try {
		await fn();
		results.push(['PASS', name]);
	} catch (err) {
		results.push(['FAIL', `${name}: ${err.message.split('\n')[0]}`]);
	}
}

const ctx = await chromium.launchPersistentContext(
	mkdtempSync(path.join(tmpdir(), 'lv-ext-')),
	{
		channel: 'chromium', // new headless, which can load extensions
		executablePath: process.env.PW_CHROMIUM_PATH || undefined,
		headless: true,
		args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
	},
);

await ctx.route(`${API}/**`, (route) => {
	const req = route.request();
	const {pathname} = new URL(req.url());
	const key = `${req.method()} ${pathname}`;
	calls.push(key);
	if (req.postData()) bodies[key] = req.postDataJSON();
	switch (key) {
		case 'POST /v1/auth/login':
			return route.fulfill(ok({user, access_token: 'at', refresh_token: 'rt'}));
		case 'GET /v1/user':
		case 'GET /v1/user/':
			return route.fulfill(ok(user));
		case 'POST /v1/bookmarks/exists':
			return route.fulfill(ok({exists: existing.has(req.postDataJSON()?.url)}));
		case 'GET /v1/parser':
			return route.fulfill(
				ok({
					title: 'An article',
					description: 'About things',
					image: '',
					favicon: '',
				}),
			);
		case 'POST /v1/bookmarks':
			if (req.postDataJSON()?.url === failAt)
				return route.fulfill({
					status: 500,
					contentType: 'application/json',
					body: '{"ok":false,"error":"server is down"}',
				});
			creates.push(req.postDataJSON());
			return route.fulfill(ok(bookmark));
		case 'GET /v1/bookmarks/bmk_1':
			return route.fulfill(ok(bookmark));
		case 'GET /v1/collections':
			return route.fulfill(ok([]));
		case 'POST /v1/qr-auth/new':
			return route.fulfill(
				ok({endpoint: 'https://app.linkvite.io/qr-auth/x', token: 't'}),
			);
	}
	return route.fulfill({
		status: 404,
		contentType: 'application/json',
		body: '{"ok":false,"error":"unmocked"}',
	});
});
await ctx.route(
	/^https:\/\/(example\.test|app\.linkvite\.io|linkvite\.io)\//,
	(route) =>
		route.fulfill({
			status: 200,
			contentType: 'text/html',
			body: '<title>An article</title><meta name="description" content="About things"><style>p{}</style><script>window.secret = 1</script><h1>An article</h1><p>Body text.</p>',
		}),
);
await ctx.route(/ws\.linkvite\.io/, (route) => route.abort());

let [sw] = ctx.serviceWorkers();
await step('service worker starts', async () => {
	sw ??= await ctx.waitForEvent('serviceworker', {timeout: 10_000});
	assert.match(sw.url(), /^chrome-extension:\/\/[a-p]{32}\/background\.js$/);
});
const id = sw.url().split('/')[2];
const popupURL = (q = '') => `chrome-extension://${id}/popup.html${q}`;

await step('manifest is MV3 with the omnibox keyword', async () => {
	const m = await sw.evaluate(() => chrome.runtime.getManifest());
	assert.equal(m.manifest_version, 3);
	assert.equal(m.name, 'Linkvite');
	assert.equal(m.omnibox?.keyword, 'lv');
});

const article = await ctx.newPage();
await article.goto(PAGE);
const tabId = await sw.evaluate(
	async (url) => (await chrome.tabs.query({url}))[0]?.id,
	PAGE,
);
const stored = (key) =>
	sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);

const popup = await ctx.newPage();
await step(
	'signed out: saves the page in this browser, with a warning',
	async () => {
		assert.ok(tabId, 'found the article tab');
		await popup.goto(popupURL(`?window=1&page=save&tabId=${tabId}`));
		await popup.locator('[data-guest-warning]').waitFor({timeout: 10_000});
		await popup.getByText(/saved in this browser only/i).waitFor();
		assert.equal(await popup.getByLabel('Collection').count(), 0);
		await popup.getByRole('button', {name: 'Save on this device'}).click();
		await popup.locator('[data-guest-list] li').waitFor();
		const saved = await stored('guest');
		assert.equal(saved.length, 1);
		assert.equal(saved[0].url, PAGE);
		assert.equal(saved[0].title, 'An article');
		assert.equal(saved[0].page?.source, 'dom');
		assert.ok(!calls.length, `nothing sent while signed out: ${calls}`);
	},
);

await step('signed out: saving the same page again updates it', async () => {
	await popup.getByLabel('Title').fill('My article');
	await popup.getByRole('button', {name: 'Update'}).click();
	await popup.locator('[data-guest-list]').getByText('My article').waitFor();
	assert.equal((await stored('guest')).length, 1);
});

await step('signed out: saves a link from the context menu', async () => {
	const link = await ctx.newPage();
	await link.goto(
		popupURL(
			`?window=1&page=link&url=${encodeURIComponent('https://example.test/other')}&text=Other`,
		),
	);
	await link.getByRole('button', {name: 'Save on this device'}).click();
	await link.locator('[data-guest-list] li').nth(1).waitFor();
	const saved = await stored('guest');
	assert.deepEqual(
		saved.map((g) => g.url),
		['https://example.test/other', PAGE],
	);
	await link.close();
});

await step('signed out: a saved link can be removed', async () => {
	const link = await ctx.newPage();
	await link.goto(
		popupURL(
			`?window=1&page=link&url=${encodeURIComponent('https://example.test/gone')}&text=Gone`,
		),
	);
	await link.getByRole('button', {name: 'Save on this device'}).click();
	await link.getByRole('button', {name: 'Remove Gone'}).click();
	await link.getByRole('button', {name: 'Save on this device'}).waitFor();
	assert.equal((await stored('guest')).length, 2);
	await link.close();
});

await step(
	'signs in with a password (and can step back out of it)',
	async () => {
		await popup.getByRole('button', {name: 'Sign in', exact: true}).click();
		await popup.getByLabel('Email or username').waitFor({timeout: 10_000});
		await popup.getByText('Create an account').waitFor();
		await popup.getByText('Continue without an account').click();
		await popup.locator('[data-guest-warning]').waitFor();
		await popup.getByText('Sign in to keep them').click();
		await popup.getByLabel('Email or username').fill('kayode');
		await popup.getByLabel('Password').fill('correct horse');
		await popup.getByRole('button', {name: /sign in/i}).click();
		await popup
			.getByLabel('Email or username')
			.waitFor({state: 'detached', timeout: 10_000});
		assert.ok(calls.includes('POST /v1/auth/login'), 'login request sent');
	},
);

await step('signed in: uploads what was saved in this browser', async () => {
	const banner = popup.locator('[data-guest-upload]');
	await banner.getByText(/2 links saved in this browser/).waitFor();
	assert.equal((await stored('guest')).length, 2, 'nothing uploads by itself');
	existing.add('https://example.test/other');
	await banner.getByRole('button', {name: 'Upload 2 links'}).click();
	await banner.waitFor({state: 'detached', timeout: 10_000});
	await popup
		.getByText(/Uploaded 1 link; 1 already in your Linkvite/)
		.waitFor();
	assert.equal((await stored('guest')).length, 0, 'local copies removed');
	assert.equal(creates.length, 1, 'the one already in the account is skipped');
	// the edited title goes as the user's; the page's own data as client_metadata
	assert.equal(creates[0].url, PAGE);
	assert.equal(creates[0].title, 'My article');
	assert.equal(creates[0].client_metadata?.source, 'dom');
	existing.clear();
});

await step('signed in: nothing is kept in this browser', async () => {
	assert.equal(await popup.locator('[data-guest-warning]').count(), 0);
	assert.equal(await popup.locator('[data-guest-upload]').count(), 0);
});

await step('an upload that fails keeps the rest for another try', async () => {
	await sw.evaluate(async () => {
		const g = (n) => ({
			id: `g${n}`,
			url: `https://example.test/q${n}`,
			title: `Q${n}`,
			description: '',
			tags: '',
			cover: '',
			favicon: '',
			starred: false,
			savedAt: n,
		});
		await chrome.storage.local.set({guest: [g(3), g(2), g(1)]});
	});
	failAt = 'https://example.test/q2';
	const banner = popup.locator('[data-guest-upload]');
	await banner.getByRole('button', {name: 'Upload 3 links'}).click();
	await banner.getByText(/Stopped after 1 of 3/).waitFor({timeout: 10_000});
	// oldest first: q1 went up, q2 failed, q3 never tried
	assert.deepEqual(
		(await stored('guest')).map((g) => g.id),
		['g3', 'g2'],
	);
	failAt = '';
	await banner.getByRole('button', {name: 'Try again'}).click();
	await banner.waitFor({state: 'detached', timeout: 10_000});
	assert.equal((await stored('guest')).length, 0);
});

const save = await ctx.newPage();
await step('saves a page (context-menu window)', async () => {
	await save.goto(popupURL(`?window=1&page=save&tabId=${tabId}`));
	await save.getByRole('button', {name: /^save$/i}).click({timeout: 10_000});
	await save.getByText('Saved to Linkvite.').waitFor({timeout: 10_000});
	assert.ok(calls.includes('POST /v1/bookmarks'), 'create request sent');
	const body = bodies['POST /v1/bookmarks'];
	// the page's own metadata goes as client_metadata; unedited fields aren't
	// sent as if the user typed them
	assert.equal(body.client_metadata?.source, 'dom', JSON.stringify(body));
	assert.ok(body.client_metadata.title, 'page title sent');
	assert.equal(body.title, undefined, 'unedited title not sent explicitly');
	// the page as the user had it, for reader mode on sites that block servers
	assert.ok(body.client_html?.includes('<p>Body text.</p>'), 'page html sent');
	assert.ok(!body.client_html.includes('<script'), 'scripts stripped');
	assert.ok(!body.client_html.includes('<style'), 'styles stripped');
});

await step('"Open" opens the bookmark in a normal tab', async () => {
	const opened = ctx.waitForEvent('page', {
		predicate: (p) => p.url().includes('/bookmarks/bmk_1'),
		timeout: 10_000,
	});
	await save.getByRole('button', {name: /^open$/i}).click();
	await opened;
});

await ctx.close();

for (const [s, name] of results) console.log(`${s}  ${name}`);
const failed = results.filter(([s]) => s === 'FAIL').length;
console.log(`-- ${results.length - failed} passed, ${failed} failed`);
if (failed) {
	console.log('API calls:', calls.join(', '));
	process.exitCode = 1;
}
