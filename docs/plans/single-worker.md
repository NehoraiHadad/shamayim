# Plan: one Cloudflare Worker for the app and its API

Status 2026-11-29: done. Both app domains are on the Worker, the Pages project is deleted (the owner chose not to keep it a
week), and Workers Builds deploys `main` from the repository root (README, Deploy). The original plan follows.
Workers, Pages, DNS and Workers Builds rights). The cloud sessions only have a KV-read token.

## Why

Today there are two services:
- **Pages project `shamayim`.** It serves the built app. It is connected to GitHub and builds `main` (and, as the
  dashboard shows, branches too).
- **Worker `shamayim-weather`.** It is the API at `shamayim-api.nehoraihadad.com`: the Open-Meteo cache, the IMS
  token, the cron jobs and KV. It is not connected to GitHub and is deployed by hand. So a merged Worker change
  (for example `/v1/ims` in [NehoraiHadad/shamayim#16](https://github.com/NehoraiHadad/shamayim/pull/16)) reaches
  nobody until someone runs `wrangler deploy`.

Cloudflare now recommends Workers with static assets over Pages
([migrate from Pages](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)).

With one Worker:
- **One deploy:** one Git connection and one deploy, so the app and the API always ship together.
- **One origin:** the app and the API share one origin, so the API calls are same-origin and need no CORS.
- **Same cost:** asset requests are free and unlimited, as on Pages.

## What the documentation says (checked 2026-11-29)

- **Assets:** `assets.directory` points at the build output (`dist/`). Requests that match a file are served without
  running the Worker.
  - `not_found_handling = "single-page-application"` serves `index.html` for other paths. This is what Pages does
    when there is no `404.html`.
  - `run_worker_first = ["/v1/*"]` sends the API paths to the Worker first, and only those.
- **Headers and redirects:** `_headers` and `_redirects` work the same as on Pages, but only on asset responses, not
  on Worker responses.
  - Our `public/_headers` sets the caching of `sw.js`, the manifest, `index.html` and `/assets/*`, plus security
    headers. All of these are assets, so it carries over unchanged.
- **Limits:**
  - 20,000 asset files per version on the free plan (`public/` has about 1,400 today), 25 MiB per file.
  - 100 `_headers` rules.
  - 5 cron triggers per account on the free plan; we use 3.
  - 100,000 Worker requests a day on the free plan, now shared with nothing else, since asset requests do not count.
  - On the free plan, paths matched by `run_worker_first` get 429 once the daily quota is spent.
- **Custom domains:** Workers custom domains need the zone on Cloudflare. `nehoraihadad.com` already is (the API
  uses one).
- **Builds:** Workers Builds (Settings → Build) takes:
  - a root directory, a build command and a deploy command (default `npx wrangler deploy`);
  - a production branch;
  - optional preview builds (`npx wrangler preview`, a Preview URL per branch).

  Builds uses the Wrangler version in `package.json`. Previews do not run cron triggers.
- **Migration steps:** the documented path is: config with `assets` → `wrangler deploy --dry-run` → deploy → move the
  custom domains → `wrangler pages project delete` once traffic has moved.

## Target configuration

One Worker, keeping the name `shamayim-weather` so its KV binding, secrets (`IMS_TOKEN`), cron triggers, rate limits
and the API domain all stay. Its `wrangler.toml` gains:

```toml
[assets]
directory = "../dist"                 # the app's Vite build, relative to worker/wrangler.toml
binding = "ASSETS"
not_found_handling = "single-page-application"
run_worker_first = ["/v1/*"]
```

Domains on the Worker:
- **`shamayim.nehoraihadad.com` and `sky.nehoraihadad.com`:** moved from Pages.
- **`shamayim-api.nehoraihadad.com`:** kept. Installed copies of the app (it is a PWA) keep calling it until they
  update. It serves both the app and the API, which is harmless.

The app:
- **Same-origin calls:** set `VITE_WEATHER_API_BASE` to the app's own origin. Production builds then call `/v1/...`
  on the same host.
  - `weatherUrl` treats an empty base as "call Open-Meteo directly", so do not leave it empty.
  - Either keep a full URL (`https://shamayim.nehoraihadad.com`), or teach `weatherApi.ts` that `"/"` means same
    origin, with a test.
- **CORS:** keep `ALLOWED_ORIGINS` as it is for the API domain and old clients. Same-origin requests do not need it.
- **Service worker:** the PWA's `navigateFallback: 'index.html'` only handles navigations, so `/v1/*` fetches are not
  affected. Check this once in the browser.

## Steps

1. **Before anything (can be done today, independent of the merge):** connect the existing Worker to GitHub.
   - Where: dashboard → Workers & Pages → shamayim-weather → Settings → Build.
   - Root directory: `worker`. Build command: `npm ci`. Deploy command: `npx wrangler deploy`. Production branch:
     `main`.
   - Then merging #16 deploys `/v1/ims`. This alone fixes the deploy gap; the rest is consolidation.
2. **Branch work** (in this repo, one PR):
   - `worker/wrangler.toml`: the `[assets]` block above.
   - Worker code: requests that are not `/v1/*` never reach the Worker with `run_worker_first`, so `handle()` needs
     no change. Add a test that the routes list matches the paths `handle()` serves (`/v1/*` only).
   - `.env.production`: the API base, as above, plus a `weatherApi.ts` test for it.
   - Workers Builds settings change to:
     - Root directory: the repository root.
     - Build command: `npm ci && npm run build && npm --prefix worker ci`.
     - Deploy command: `cd worker && npx wrangler deploy`.

     Write these into `README.md` (replace the manual-deploy section).
   - `.github/workflows/ci.yml`: the comment "Cloudflare Pages deploys main only" becomes the Worker. Optionally add
     a CI step `cd worker && npx wrangler deploy --dry-run` after `npm run build`, to catch a broken assets config
     before merge.
3. **Validate locally:**
   - `npm run build`, then `cd worker && npx wrangler deploy --dry-run`. Check the asset count and that the config
     validates.
   - `npx wrangler dev`, and check:
     - `/` serves the app;
     - `/some/deep/path` serves `index.html`;
     - `/v1/live?latitude=32&longitude=35` answers JSON;
     - `/assets/*.js` carries `immutable`;
     - `sw.js` carries `no-cache`.
4. **Deploy alongside Pages:**
   - `npx wrangler deploy` from the branch (or merge, if Builds is connected).
   - Check the `*.workers.dev` URL and `shamayim-api.nehoraihadad.com` (which now also serves the app).
   - Production users are still on Pages at this point.
5. **Move the domains,** one at a time, starting with `sky.nehoraihadad.com`:
   - Remove it from the Pages project (Custom domains → remove).
   - Delete its CNAME.
   - Add it to the Worker (Settings → Domains & Routes → Custom domain, or `routes` in `wrangler.toml`).
   - Check the site, the hourly strip (it needs `/v1/live`) and the footer, then do `shamayim.nehoraihadad.com`.
   - Expect a few minutes for the certificate.
6. **Keep Pages for a week as the rollback:** moving a domain back is the same steps in reverse. Then turn off its Git
   builds, and after another quiet week delete the project (`npx wrangler pages project delete shamayim`).
   `shamayim.pages.dev` disappears with it: nothing in the app needs it, but remove it and its preview pattern from
   `ALLOWED_ORIGINS` in the same PR.
7. **Previews (optional):** to get branch previews back, enable preview builds in Workers Builds. Add a `previews`
   block to the config with test bindings (a separate KV namespace, no IMS token), because previews do not use
   production settings.

## Risks and checks

- **Deploy timing:** the app and the API now deploy together. A broken Worker build blocks the app too. The
  `--dry-run` CI step is the guard.
- **Free-plan quota:** unchanged in practice. Asset requests are free; only `/v1/*` counts, as today.
- **Version skew:** an open tab with old HTML may ask for an `/assets/` file the new version lacks. The Vite build
  hashes names and the PWA precaches, so this is the same as on Pages. See the docs' "version skew" page if 404s on
  `/assets/` show up in Worker logs.
- **The Cache API** works on the custom domains as before (`proxy.ts` relies on it).
- **Do not** move the IMS token or KV. The Worker keeps its name and bindings, so nothing is re-created.

## What the local session needs

- `wrangler login`, with rights for Workers, Pages, DNS on `nehoraihadad.com`, and Workers Builds. Or the dashboard,
  for steps 1, 5 and 6.
- Node 22 and the repository. Steps 2–4 are ordinary code and local commands.
