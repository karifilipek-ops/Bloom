# Supplement Check: source availability report

Findings as of **1 December 2026**, from each source's own website, robots.txt and published terms. Nothing here
was obtained by bypassing authentication, CAPTCHAs, bot protection or rate limits. Where a site blocked automated
requests, that block is recorded as a finding and was not worked around.

## Summary

| Source | Can integrate now? | Automated sync | Product-level | Batch-level | Integration route | Cost / limits |
|---|---|---|---|---|---|---|
| **NIH DSLD** (catalog) | **Yes, integrated** | Yes (weekly ETag check, bulk CSV) | Yes (214,780 labels; 121,959 on market) | No | Bulk download, CC0 | Free. ~93 MB download when NIH republishes |
| **NSF Certified for Sport** | No, needs permission | After agreement | Yes (≈2,693 listings, flavours, country) | Yes (lot numbers listed) | Authorized feed | Written permission required for commercial reuse |
| **NSF Contents Certified (NSF/ANSI 173)** + GMP listings | No, needs permission | After agreement | Yes (finished products vs raw ingredients separated) | No | Authorized feed | Same NSF terms |
| **Informed Sport** (LGC) | No, needs permission | After agreement | Yes (≈511 brands) | Yes (every batch listed) | Authorized feed | Search pages behind a Cloudflare challenge |
| **Informed Choice** (LGC) | No, needs permission | After agreement | Yes | Tested batches only | Authorized feed | Same LGC platform |
| **Informed Protein** (LGC) | No, needs permission | After agreement | Yes | Yes (tested batch numbers) | Authorized feed | Methodology not yet reviewed |
| **USP Verified** | No, needs permission | After agreement | Yes (160+ products) | No | Authorized feed | quality-supplements.org returns Akamai 403 to automated clients |
| **BSCG** | No, needs permission | After agreement | Yes (programme, category) | Yes (4 years of lots) | Authorized feed | "All rights reserved" |
| **SGS Nutrasource** (IFOS, IKOS, IAOS, IPRO, NutraStrong, Creatine Verification) | No, needs permission | After agreement | Yes | Yes (lot search; per-lot reports with measured values) | Authorized feed (+ report values) | No published data licence |
| **ConsumerLab** | No | No | Yes (paywalled) | Sometimes | Licence, or reviewed individual reports | Commercial; paid subscription |
| **Labdoor** | No | No | Yes | Sometimes | Licence | Terms: "personal, individual use only, and not for commercial or external use" |
| **Brand certificates of analysis** | Yes, by manual review | No | Yes | Yes | Manual import (`state/lab-reports/`) | Staff time; must authenticate with the lab |
| **User submissions** | Yes | No | — | — | Review queue (GitHub issues) | Needs two env vars on Vercel |

**What users see today.** The catalog search, barcode lookup, label claims and category browsing are live from NIH data.
Every product page tells the truth about coverage: certification registries are "not connected yet". Each one links
to that registry's own search, pre-filled with the brand. Products whose labels print a certification mark show
"Manufacturer claims testing" with the exact statement, never "certified". No product is shown as certified, because
no certifier has granted data access yet.

## Source by source

### NIH Dietary Supplement Label Database (DSLD), integrated
- **Access:** API `https://api.ods.od.nih.gov/dsld/v9` (search-filter, label/{id}, brand-products, browse-brands,
  browse-products, ingredient-groups; CORS `*`) and full bulk exports at
  `https://api.ods.od.nih.gov/dsld/s3/data/DSLD-full-database-{CSV,JSON,XLSX}.zip`.
- **Licence:** CC0 1.0 (public domain). Terms: NIH logo may not be used; use must not suggest NIH/ODS endorsement.
- **Attribution used:** "Label data from the NIH Office of Dietary Supplements' Dietary Supplement Label Database
  (DSLD). No endorsement implied."
- **Freshness:** the bulk file was last published 16 Jan 2026 (API v9.5.0, index dated 2025-09-25). Both contain the
  same 214,780 labels, so the bulk import loses nothing against the API.
- **Decision: bulk import, not a cached API.** The site is static on Vercel. Importing the export and publishing a
  sharded static index costs nothing, never calls NIH per keystroke, stays fast under social-media spikes, and keeps
  working if NIH is down. The live API is used only when a person opens a product page (one call for the full
  Supplement Facts panel), with a link to NIH as fallback.
- **Caveat shown to users:** a DSLD listing is label information, not evidence of testing, certification, FDA
  approval or label accuracy. "Seals/Symbols" statements are surfaced as manufacturer claims.
- **Contact:** ODScomments@mail.nih.gov (no permission needed).

### NSF Certified for Sport / NSF dietary supplement listings, permission required
- **Public data:** directory at nsfsport.com with brand, product, flavour, form, package size, country of sale and
  tested lot numbers; a mobile app. The "printable list" PDF linked from the site
  (`info.nsf.org/Certified/NFL/DS-ABS_contacts.pdf`) was last modified 18 Dec 2020, so it is unusable as a current source.
  NSF/ANSI 173 finished-product and raw-ingredient listings, and GMP facility registrations, are separate listings on info.nsf.org.
- **Automated access:** robots.txt disallows `/search`; the directory page loads reCAPTCHA. No API or export found.
- **Terms:** "These materials may not be copied for commercial use or distribution, nor may these materials be
  modified or reposted to other sites, without the prior express written permission of NSF International."
- **Contact:** certifiedforsport@nsf.org · https://www.nsfsport.com/contact-us/
- **Finished product vs facility:** NSF GMP registration is facility-level and is never shown as product
  certification. Label text like "made in an NSF certified facility" is classified as a GMP statement.

### Informed Sport / Informed Choice / Informed Protein (LGC), permission required
- **Public data:** certified brands list and a product search by brand, product or batch number. Informed Sport
  lists every tested batch (all flavours); Informed Choice lists blind-tested batches.
- **Automated access:** `/supplement-search` pages return a Cloudflare challenge (`cf-mitigated: challenge`). Not bypassed.
- **Terms:** no data licence published (the legal page is a privacy notice). Treat as all rights reserved; UK
  database right likely applies.
- **Methodology (reviewed):** Informed Sport tests every batch for 285+ prohibited substances (ISO 17025) with blind
  retail purchases. Informed Choice tests three batches before certification, then monthly blind retail samples. Neither
  documents label-accuracy, potency or heavy-metal testing, and the registry records that.
- **Contact:** https://sport.wetestyoutrust.com/contact-us · https://choice.wetestyoutrust.com/contact-us

### USP Verified, permission required
- **Public data:** verified products list at quality-supplements.org (USP reported 160+ verified supplements, Nov 2025).
- **Automated access:** quality-supplements.org returned Akamai "Access Denied" to automated requests. Not bypassed.
- **Methodology (reviewed, usp.org):** declared ingredients in declared amounts; harmful levels of specified
  contaminants such as heavy metals and pesticides; dissolution; GMP audits; annual surveillance. Not a
  banned-substance screen. "USP grade" label language is classified separately and explained as *not* USP Verified.
- **Contact:** USPVerified@USP.org

### BSCG, permission required
- **Public data:** certified product and ingredient database with programme (Certified Drug Free, Certified Quality,
  Certified GMP, Certified CBD, Animal), category and sample type. Four years of lot data kept: "If a lot is not
  listed it has not been tested."
- **Automated access:** robots.txt permits crawling (behind Sucuri). Crawling permission is not a republishing licence.
- **Terms:** "BSCG LLC 2026 / All rights reserved".
- **Distinctions kept:** Drug Free (every lot, banned substances plus label claim and contaminants), Quality (one batch
  a year, identity plus 1–2 label-claim markers, contaminants, banned substances), Certified GMP (facility audits;
  never product certification), ingredient and facility certification (never transferred to finished products).
- **Contact:** info@bscg.org · +1-800-920-6605

### SGS Nutrasource, permission required
- **Public data:** certified products searchable by brand, product and lot. Per-product "Certified Product Reports"
  include measured values and limits, which is exactly what the lab-results view needs.
- **Automated access:** public pages, no robots.txt; data loaded dynamically. No published API or licence.
- **Programmes reviewed:** IFOS (content, contaminants, oxidation), IKOS (by lot), IPRO (microbes, heavy metals,
  disintegration, probiotic count; review of approved-lab results), Creatine Verification (every lot; content,
  byproducts, heavy metals, microbes). IAOS and NutraStrong are only partly documented, so their scope shows as unknown.
- **Contact:** https://info.nutrasource.ca/certifications-get-certified (ask for the certifications team)

### ConsumerLab and Labdoor, not used as certification
- **ConsumerLab:** results are behind a paid subscription; there is a separate brand-paid "Quality Certification Program".
  Not scraped. A specific result could be shown as a lab report only with a licence and after review.
- **Labdoor:** terms forbid commercial or external use; revenue comes from product sales on its own site.
  Rankings and grades are never treated as certification.

### Other sources worth adding next
- **HASTA** (Australia): batch testing for WADA-prohibited substances, every batch. Relevant for Australian users. Contact via hasta.org.au.
- **Kölner Liste / Cologne List** (Germany): lists products whose batches were tested by an anti-doping lab. Worth
  approaching for EU coverage; methodology not yet reviewed.
- **Health Canada Licensed Natural Health Products Database (LNHPD):** an open-data product catalog (licensing,
  not testing) that would extend the catalog to Canadian products.
- **FDA "Tainted products marketed as dietary supplements" list:** public-domain official warnings about hidden
  ingredients. Valuable as *positive* evidence of a problem; would need its own clearly separated display and
  careful product matching. Not added without a design review.
- **Brand-published certificates of analysis:** usable now through `state/lab-reports/` once authenticated with the lab.

## How a registry gets connected
1. The registry agrees to a route: API key, scheduled export (CSV/JSON/XML) or data-sharing agreement.
2. Map its export to the BodyMath Certification Feed (documented in `pipeline/adapters/feed.mjs`) or add a small
   fetcher in `pipeline/adapters/<source>.mjs`.
3. Record the authorization in the feed, set `integration.status` to `integrated` in `pipeline/registry/sources.json`
   with the agreed refresh schedule, and run `node cli.mjs import <source> <file> --dry-run`, then without `--dry-run`.
4. Clear the review queue (`node cli.mjs review list`) so uncertain matches are confirmed by a person.

Outreach drafts for each registry: [`outreach-emails.md`](outreach-emails.md).
