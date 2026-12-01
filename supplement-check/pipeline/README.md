# Supplement Check data pipeline

Builds the static data behind `/supplement-check/`. Node 22+ only, **no npm dependencies** (built-in `node:sqlite`,
`node:test`, `fetch`).

```
cd supplement-check/pipeline
npm run sync        # check NIH for a new export (download only if changed), rebuild ../data
npm run build       # rebuild ../data from the cached export + committed state
npm test            # unit + end-to-end tests on synthetic fixtures
npm run check       # validate registries, snapshots, lab reports
npm run status      # every source: integrated?, health, last success, last run
npm run review      # matching review queue
```
Behind a proxy, `npm run sync` sets `NODE_USE_ENV_PROXY=1` so `fetch` uses `HTTPS_PROXY`.

## Architecture

```
NIH DSLD bulk CSV (CC0) ─┐                        ┌─> data/meta.json, programs.json, lex.json
authorized cert feeds ───┼─> SQLite working DB ───┼─> data/s/  search shards (prefix-sharded)
reviewed lab reports ────┤   (rebuilt each run)   ├─> data/d/  product detail (products with evidence)
match decisions ─────────┘                        ├─> data/u/  barcode -> product
                                                  ├─> data/b/  tested lot -> product
                                                  ├─> data/c/  verified products per category
                                                  └─> ../sitemap.xml  (only pages with evidence)
```

* **Why static.** The site is plain static files on Vercel. A prebuilt, prefix-sharded index on the CDN costs
  nothing to serve, never calls an external API per keystroke, and holds up under social-media traffic.
  A query fetches one small shard (median ~0.4 KB, max ~23 KB gzipped) for its most selective word; every other
  word is checked inside that shard in the browser. The only per-view external call is the live NIH label on a
  product page (CORS-enabled, cached, with a link to NIH if it fails).
* **Working database.** `lib/db.mjs` holds the normalized schema: brands, manufacturers, products, variants,
  identifiers, aliases, ingredients, label claims, certification orgs and programs, source records, product
  certifications, tested batches, lab reports and test results, match decisions, review items, sync runs and
  submissions. It is rebuilt from scratch every run, from the NIH export (cached in `.cache/`) plus the committed
  files in `state/`, so it never needs backups. The same schema runs on Cloudflare D1 or ports to Postgres if search
  ever moves server-side.
* **Durable state is in git** (`state/`): certification snapshots with first/last-seen dates and history, lab
  reports, an append-only log of every matching decision, and sync-run history. Every change is a reviewable diff.
* **Shared logic.** Normalization, status rules and testing-scope logic live in `assets/js/sc/*.mjs` and are imported
  by both the pipeline and the page, so the browser can never disagree with the build.

## Sources and adapters
| Adapter | What it does |
|---|---|
| `adapters/dsld.mjs` | HEAD/ETag check, download, zip + CSV validation (required columns), groups label versions into products (brand + exact name + form), extracts label claims |
| `adapters/feed.mjs` | The one entry point for certification data: validates the BodyMath Certification Feed (JSON/CSV), merges into the snapshot with guardrails |
| `adapters/lab-reports.mjs` | Validates reviewed lab reports; only lab-authenticated reports change a status |

`registry/sources.json` says which sources are connected and why others aren't. `registry/programs.json` is the
methodology registry: what each program covers, quoted and linked to its own documentation with the review date.
`registry/categories.json` and `registry/synonyms.json` drive categories and query rewriting.

**Connected today:** NIH DSLD only. No certification registry offers an authorized API or export, so none is
imported. Every product page links to each registry's own search instead. See `../docs/source-availability.md`
and the outreach drafts in `../docs/outreach-emails.md`.

## Adding a certification source (once access is granted)
1. Put the received file in `imports/` (not committed) or write a fetcher in `adapters/<source>.mjs` that produces the feed format.
2. `node cli.mjs import <source> imports/<file> --dry-run`: shows added / changed / missing counts, writes nothing.
3. Set `integration.status: "integrated"` (and the agreed refresh schedule) in `registry/sources.json`.
4. `node cli.mjs import <source> imports/<file>`: updates `state/certifications/<source>.json` and rebuilds.
5. `node cli.mjs review list`, then `review match <item> <productId> --by <name>` or `review separate <item> --by <name>`, then `build`.

The feed must state what authorizes it (`"authorization"` or `--authorization`). Publicly visible is not authorized.

## Safety rules built in
* **Matching:** automatic only on an exact GTIN with an agreeing brand and no flavour conflict, or the same brand
  with an identical name (flavour included) and compatible form. Everything else is a candidate for a person; until
  confirmed, the certification stays on its own record under the certifier's naming. No transfer between flavours,
  formulations, forms, markets, batches, or from ingredients/facilities to finished products.
* **Imports:** a pull with >2% invalid rows, or fewer than 80% of previously listed records, is blocked and the last
  good snapshot is kept (`--allow-shrink` after a human check). Records that disappear become `missing`, and only
  after two pulls 14+ days apart `not_listed` ("previously certified, no longer listed; not necessarily revoked").
  They are never deleted. `--dry-run` writes nothing. Re-running the same input is idempotent.
* **Staleness:** each source has `staleAfterDays` and `hardLimitDays`. The page re-checks against today's date, so
  if the sync job stops, certifications are labelled out of date and then stop showing as current.
* **Statuses** are computed by `assets/js/sc/status.mjs`: certified / lab report verified / previously certified /
  manufacturer claims testing / no verified testing found / verification unavailable. "None found" is only used when
  a relevant connected source was actually checked; otherwise it is "unavailable".

## Automation
`.github/workflows/supplement-check.yml` runs the tests on every change, and every Monday syncs NIH, rebuilds,
validates and commits refreshed data to `main` (Vercel redeploys). A blocked or failed sync fails the job and commits
nothing. Run it manually with "dry run" from the Actions tab. If `main` is branch-protected, give the workflow
permission to push or switch the last step to opening a pull request.

## Submissions ("Can't find your supplement?")
`api/supplement-check/submit.mjs` (Vercel Function) validates input (honeypot, timing, safe public URLs only,
length limits), rate-limits per hashed IP, stores nothing about the visitor, and files a GitHub issue in a
**private** repo. Set `SC_SUBMISSIONS_REPO` and `SC_SUBMISSIONS_TOKEN` (fine-grained token, Issues read/write on that
repo only) in Vercel. Until then the endpoint returns 503 and the page says submissions aren't on yet.
`node cli.mjs submissions` lists the most-requested products and the sites people cite as evidence.

## Size
About 29 MB raw / 7 MB gzipped across ~4,300 files. NIH republishes a few times a year and the build is
deterministic, so most syncs only touch `meta.json` and state files. If history ever grows too large, publish
`supplement-check/data/` to object storage (Vercel Blob or R2) and point `createSearch({ base })` at it.
