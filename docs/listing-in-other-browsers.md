# Listing the extension in other browsers

How to publish each release beyond the Chrome Web Store. One codebase, one
version number (`package.json`), a separate package per store.

Store rules change. Facts below were read from each store's own docs on
2026-12-10; the source is linked in each section, so re-check anything that
looks off before relying on it.

| Browser                    | Store                                                                                                                | Package                     | Cost                               |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------------------- | ---------------------------------- |
| Chrome                     | Chrome Web Store ([our listing](https://chromewebstore.google.com/detail/linkvite/jdkkldhichblefcaiogghmmiijcacadn)) | `pnpm zip`                  | already paid                       |
| Brave, Arc, Vivaldi, Opera | install from the Chrome Web Store                                                                                    | none                        | none                               |
| Edge                       | Microsoft Edge Add-ons                                                                                               | `pnpm zip` (the Chrome zip) | no registration fee                |
| Firefox                    | addons.mozilla.org (AMO)                                                                                             | `pnpm zip:firefox`          | free                               |
| Safari                     | App Store ([our listing](https://apps.apple.com/us/app/linkvite-safari-extension/id6479678583))                      | `pnpm build:safari`         | Apple Developer Program membership |

## Before any submission

1. Bump `version` in `package.json` and merge to `main`.
2. `pnpm install --frozen-lockfile && pnpm lint && pnpm typecheck`
3. `pnpm build && pnpm test` (the smoke test loads the Chrome build).
4. Build each package from the same commit, so every store ships the same code:

   ```bash
   pnpm zip            # .output/linkvite-extension-<version>-chrome.zip
   pnpm zip:firefox    # ...-firefox.zip and ...-sources.zip
   pnpm build:safari   # .output/safari-mv3
   ```

   Pushing a `v<version>` tag makes CI attach the zips to a GitHub release
   (`.github/workflows/release.yml`); use those if you'd rather not build locally.
5. Have ready, because every store asks for them: the privacy policy URL
   (`https://docs.linkvite.io/legal/privacy`), a support contact, a one-line
   purpose ("Save and organize bookmarks in Linkvite"), a reason for each
   permission (table below), screenshots at 1280×800, and a test account the
   reviewer can sign in with.

### Why each permission

Reviewers at every store ask. Keep the answers the same everywhere.

| Permission                      | Why                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------- |
| `storage`                       | The session, settings, and links saved before signing in                                     |
| `activeTab`, `scripting`        | Read the title, description and image of the page being saved, when the user asks to save it |
| `contextMenus`                  | "Save page / link / image to Linkvite"                                                       |
| `identity` (not Safari)         | "Continue with Linkvite" (OAuth)                                                             |
| `tabs` (optional, asked on use) | "Save all tabs" needs their titles and URLs                                                  |
| host `<all_urls>`               | The page being saved can be any site; nothing runs until the user saves                      |

The extension loads no remote code. It sends the saved page's URL, metadata
and (when the user is signed in) page HTML to `api.linkvite.io`, and nothing
anywhere else. Signed out, saves stay in the browser.

## Chromium browsers without their own listing

Brave, Arc and Vivaldi install straight from the Chrome Web Store listing;
nothing to do. Opera can too, and also runs its own add-ons catalog
(addons.opera.com) if a native listing is ever wanted; we haven't used it and
this runbook doesn't cover it.

After a release, open the Chrome listing in Brave and Arc, install, and check
that sign-in, saving a page and `lv` in the address bar work.

## Microsoft Edge

Source: [Register as an Edge extension developer](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/create-dev-account),
[Publish an Edge extension](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/publish/publish-extension).

**One-time setup**

1. Register at <https://partner.microsoft.com/dashboard/microsoftedge/public/login>.
   No registration fee. The owner must be a personal Microsoft account (signing
   in with GitHub creates one); work or school accounts can't register.
2. Choose Individual or Company. It can't be changed later, and company
   verification takes from a few days to a few weeks, so decide before starting.

**Each release**

1. Partner Center → the extension (first time: Create new extension) →
   Packages → upload `linkvite-extension-<version>-chrome.zip`. Fix validation
   errors and re-upload.
2. Availability: Public, all markets.
3. Properties: category (required); website and support contact.
4. Privacy: single purpose description (required), a justification for every
   permission (table above), remote code: none, the data usage checkboxes, and
   the privacy policy URL.
5. Store listing, per language: description of 250 to 10,000 characters, a
   square logo (300×300 recommended, 128×128 minimum), up to 6 screenshots at
   640×480 or 1280×800. The name and short description come from the manifest.
6. Publish. In "Notes for certification" give the test account and, for an
   update, what changed.

Certification can take up to seven business days. An update is the same flow
with a new zip.

**Edge specifics.** `identity.launchWebAuthFlow` works, but the redirect URL
contains the Edge extension id, which differs from Chrome's. Add
`https://<edge-extension-id>.chromiumapp.org/` to the OAuth app's redirect
URIs once the listing exists, or "Continue with Linkvite" fails in Edge only.

## Firefox

Source: [Submitting an add-on](https://extensionworkshop.com/documentation/publish/submitting-an-add-on/),
[Source code submission](https://extensionworkshop.com/documentation/publish/source-code-submission/).

**One-time setup:** a Firefox account, then the Developer Hub at
<https://addons.mozilla.org/developers/>. Free.

**Each release**

1. `pnpm zip:firefox` writes two files to `.output/`:
   `linkvite-extension-<version>-firefox.zip` (the add-on) and
   `linkvite-extension-<version>-sources.zip` (the source).
2. Submit at <https://addons.mozilla.org/developers/addon/submit/>. Choose
   **On this site** (listed on AMO). "On your own" is self-distribution with
   no listing; we don't use it.
3. Upload the `-firefox.zip` (200 MB limit). The validator blocks on errors.
   Warnings can go through, but security or privacy warnings can fail review.
4. When asked whether the code is minified or bundled, say yes and upload the
   `-sources.zip`. This is required for us: the build uses a bundler. It has
   to be attached to **every** version, not just the first.
5. In the reviewer notes paste the build steps below. The reviewer rebuilds
   and diffs against what we uploaded; the docs say "There must be no
   differences", so build the upload with exactly these commands.

   ```
   Requirements: Node 24, pnpm 10.30.3 (corepack enable).
   pnpm install --frozen-lockfile
   pnpm zip:firefox
   Output: .output/firefox-mv3 (unpacked) and the -firefox.zip
   ```

   The reviewer's default machine is Ubuntu 24.04 on ARM64 with Node 24 and
   npm; say that pnpm is needed, or the submission can be rejected.
6. Tick "This add-on has a privacy policy" and give the policy, since saved
   pages are sent to our API.

Mozilla's page states no review time; the result arrives by email.

**Firefox specifics**

- The add-on id is fixed in `wxt.config.ts` (`extension@linkvite.io`, minimum
  Firefox 115). Never change it: a new id is a new add-on to Firefox and
  existing users stop getting updates.
- OAuth: add the URL `browser.identity.getRedirectURL()` returns in Firefox to
  the OAuth app's redirect URIs (see the README).
- Build environment variables change the output. If a release is built with
  `WXT_OAUTH_CLIENT_ID` set, put the same value in the reviewer notes so their
  build matches. It's a public client id, not a secret.
- Firefox has been adding a manifest key that declares data collection
  (`data_collection_permissions`). The pages above don't mention it, so check
  whether the validator now asks for it before the next submission.

## Safari

Source: [Distributing your Safari web extension](https://developer.apple.com/documentation/safariservices/distributing-your-safari-web-extension),
[Packaging and distributing with App Store Connect](https://developer.apple.com/documentation/safariservices/packaging-and-distributing-safari-web-extensions-with-app-store-connect),
[Safari extensions: submission](https://developer.apple.com/safari/extensions/submission).

A Safari extension ships inside an app on the App Store. We already have the
app record (id `6479678583`), so every release is an update to it, never a
new app. Both routes need an Apple Developer Program membership.

**Route A: Xcode (what the README describes)**

1. `pnpm build:safari`
2. `xcrun safari-web-extension-converter .output/safari-mv3` creates an Xcode
   project with a macOS app, and an iOS/iPadOS app if asked. To add iOS to an
   existing macOS project, rerun it with `--rebuild-project`.
3. In Xcode set the bundle id and team to match the existing listing, and set
   the version and build number above the last one shipped.
4. Product → Archive → Distribute App → App Store Connect.
5. In App Store Connect add the build to a new version of the app, fill in
   "What's New", and submit for review. TestFlight is available for testing
   first.

Keep the generated Xcode project out of git unless it has been changed by
hand; it's regenerated from `.output/safari-mv3` every release.

**Route B: Safari Web Extension Packager (no Xcode)**

1. `pnpm build:safari`, then zip the **contents** of `.output/safari-mv3`
   (the manifest at the top level of the zip).
2. App Store Connect → Users and Access → Xcode Cloud → Safari Web Extension
   Packager → Upload the zip. It builds the macOS and iOS apps for us. Build
   time counts against the 25 Xcode Cloud hours a month the membership includes.
3. Test through TestFlight, then add the build to the app and Submit.

Apple's forums have recent threads about the Packager section not appearing
or exports failing. If Route B misbehaves, use Route A rather than waiting.

**Safari specifics**

- No `identity` API: "Continue with Linkvite" is hidden, sign-in is password
  or QR. Already handled in `wxt.config.ts` and `components/sign-in.tsx`.
- No address-bar keyword: `lv` search doesn't exist in Safari. Don't put it in
  the Safari listing's description or screenshots.
- Users must turn the extension on (Safari → Settings → Extensions) and allow
  it on websites. Say so in the listing; it's the most common "it doesn't
  work" report.

## After every release

| Check                                            | Chrome | Edge | Firefox | Safari |
| ------------------------------------------------ | ------ | ---- | ------- | ------ |
| Installs from the store listing                  |        |      |         |        |
| Sign in: password, QR                            |        |      |         |        |
| "Continue with Linkvite"                         |        |      |         | n/a    |
| Save without an account, then sign in and upload |        |      |         |        |
| Save page, link, image, all tabs                 |        |      |         |        |
| `lv` in the address bar                          |        |      |         | n/a    |

Then update the download page (`linkvite.io/download`) and
`links` in `packages/static/configs/texts.json` (linkvite repo) with any new
listing URL. Today only `chrome_extension` is there.

## Still to do the first time

- Create the Edge and Firefox listings; neither exists yet as far as this
  repo shows. Record the listing URLs and extension ids here once they do.
- Register the Edge and Firefox redirect URLs on the OAuth app.
- Decide Individual or Company for Partner Center before registering.
