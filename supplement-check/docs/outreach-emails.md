# Data-access emails (ready to send)

Addresses were checked on each organization's own website or documents on 1 Dec 2026.
Send in this order: NSF → Informed (LGC) → USP → BSCG → SGS Nutrasource → ConsumerLab (optional).
Send each one separately (not CC'd together). If bodymath.io isn't your live domain yet, swap in your real one.

The label counts in each email come from the NIH Dietary Supplement Label Database export of 16 Jan 2026:
products currently on the market whose label statements mention each mark (see `pipeline/lib/classify.mjs`).

| # | Organization | Send to | Where the address comes from |
|---|---|---|---|
| 1 | NSF (Certified for Sport + NSF/ANSI 173) | **certifiedforsport@nsf.org** | nsfsport.com/contact-us |
| 2 | LGC (Informed Sport, Informed Choice, Informed Protein) | **wetestyoutrust@lgcgroup.com** | LGC's Aug 2025 Informed white paper ("please contact the INFORMED team at…") |
| 3 | USP Verified | **USPVerified@USP.org** | usp.org Dietary Supplements Verification Program page |
| 4 | BSCG | **info@bscg.org** | bscg.org certified database page ("Please email info@bscg.org…") |
| 5 | SGS Nutrasource (IFOS, IKOS, IPRO, NutraStrong, Creatine) | **Form:** https://info.nutrasource.ca/certifications-get-certified | No public email; paste the email into the form's message box |
| 6 | ConsumerLab (optional) | **bizdev@consumerlab.com** | consumerlab.com/contact |

---

## 1. NSF
**To:** certifiedforsport@nsf.org
**Subject:** Your mark is on 135 labels. Can shoppers check it?
*(alt: 135 labels show Certified for Sport. Who's checking?)*

Hi NSF Certified for Sport team,

We want the same thing: people should be able to trust what's in the supplements they take. I'm writing to ask for your help making NSF certification easier for shoppers to check at the moment they're deciding what to buy.

Here's the problem. Among supplements currently on the market in the NIH Dietary Supplement Label Database, 135 products show the Certified for Sport mark on their label, and more than 400 show an NSF certification mark. More than 5,000 others just say "third-party tested" without saying who tested them or for what. Standing in a store or scrolling online, a shopper can't tell a current certification from an old label, a facility registration from a product certification, or a real program from marketing copy. And most of them never open your directory to check.

So I built Supplement Check at BodyMath (bodymath.io). It's a free tool where anyone can search a product, brand or barcode and see whether it holds a current, product-specific certification, who issued it, what that certification covers and what it doesn't, and whether their exact flavor, size and batch are included.

I built it to be neutral on purpose: no ads, no affiliate links, no paid placements, no made-up "quality scores". It never says "certified" unless the certifier's own data confirms it, and every result links back to the official listing as the source of truth.

Because NSF requires written permission, today the tool can only say "this label shows the NSF mark, check NSF's site." With your data, it could confirm the certification in seconds and show shoppers when a mark on an older label isn't backed by a current listing.

Would NSF consider providing an API or a regular data export (CSV/Excel) of Certified for Sport listings, and ideally NSF/ANSI 173 finished products? For each listing we'd need the brand, product, flavor, form, size, country, status and listing link, plus UPC and tested lot numbers if possible.

In return we will:
- show "Verified with NSF on [date]" with a link to your official listing;
- update on your schedule and remove anything that leaves your list;
- never extend a certification to a different flavor, size or formula than the one you list;
- describe the program exactly as NSF does, and use your logo only with your approval.

Could we set up a quick conversation? I'm happy to share a private preview.

Thanks,
Tony
BodyMath · bodymath.io · @trainbloom

---

## 2. LGC (Informed Sport / Informed Choice / Informed Protein)
**To:** wetestyoutrust@lgcgroup.com
**Subject:** Your mark is on 550+ labels. Can shoppers check the batch?
*(alt: We test, you trust: helping shoppers find the trust part)*

Hi INFORMED team,

"We test, you trust" sums up why I'm writing. Your testing only protects people if they can find it when they're choosing a product, and right now most never do.

Among supplements currently on the market in the NIH Dietary Supplement Label Database, more than 550 products show an Informed Choice mark on their label and 142 show Informed Sport. More than 5,000 others just say "third-party tested" without saying who tested them or for what. To a shopper these all look the same. Very few know that Informed Sport tests every batch while other programs test once a year, or that the tub in their hand might come from a batch nobody tested.

So I built Supplement Check at BodyMath (bodymath.io). It's a free tool where anyone can search a product, brand or barcode, type in the batch number from their tub, and see whether that exact batch was tested, by whom, and what the program covers.

I built it to be neutral on purpose: no ads, no affiliate links, no paid placements, no made-up "quality scores". It never says "certified" unless the certifier's own data confirms it, and every result links back to the official listing as the source of truth.

Your supplement search isn't open to automated access, and we haven't tried to get around that. Instead, I'd like to ask for an authorized feed. Could LGC provide an API or a regular export for Informed Sport, Informed Choice and Informed Protein? We'd need the brand, product, flavor, region, status and product page link, plus tested batch numbers and test dates.

We'll describe each program the way you do: Informed Sport as every-batch banned-substance testing, Informed Choice as regular blind retail testing. We won't claim label-accuracy or heavy-metal testing your programs don't include. Every record will link back to your listing, be updated on your schedule, and use your logo only per your brand standards.

Could we set up a quick call, or could you point me to the right person? I'm happy to share a private preview.

Thanks,
Tony
BodyMath · bodymath.io · @trainbloom

---

## 3. USP
**To:** USPVerified@USP.org
**Subject:** "USP grade" isn't USP Verified, but shoppers can't tell
*(alt: 245 labels carry your Verified Mark. Can shoppers tell?)*

Hi USP Verification team,

We share a goal: people should be able to trust that a supplement contains what its label says. I'm writing because the USP Verified Mark is getting lost in a sea of look-alike claims, and I'd like to help fix that.

Among supplements currently on the market in the NIH Dietary Supplement Label Database, 245 products show the USP Verified Mark on their label. Nearly 2,800 others mention USP in other ways, like "USP grade" or "meets USP standards". Most shoppers can't tell the difference, so a manufacturer's own wording gets the same trust as your audits and testing.

So I built Supplement Check at BodyMath (bodymath.io). It's a free tool where anyone can search a product, brand or barcode and see whether it is actually USP Verified, what that verification covers (identity, strength, contaminants, dissolution, manufacturing), and why "USP grade" on a label isn't the same thing.

I built it to be neutral on purpose: no ads, no affiliate links, no paid placements, no made-up "quality scores". It never says "verified" unless the verifier's own data confirms it, and every result links back to the official listing as the source of truth.

quality-supplements.org blocks automated access, which we respect. Could USP share the current USP Verified dietary supplement list as a file or API, or under a simple data-use agreement? We'd need the product, brand, form, strength/variant, UPC if available, status, verified date and listing link.

We'll describe the program in USP's own words, link each product to USP, update on your schedule, and never use the USP Verified Mark without written permission.

Who would be the right person to talk to? I'm happy to share a private preview.

Thanks,
Tony
BodyMath · bodymath.io · @trainbloom

---

## 4. BSCG
**To:** info@bscg.org
**Subject:** Can a drug-tested athlete check their lot in 5 seconds?
*(alt: "If a lot is not listed, it has not been tested." Can buyers check?)*

Hi BSCG team,

For a drug-tested athlete, soldier or first responder, one contaminated scoop can cost a career. I know that's why BSCG exists, and it's why I'm writing.

Among supplements currently on the market in the NIH Dietary Supplement Label Database, nearly 100 products show a BSCG mark on their label. More than 5,000 others just say "third-party tested" without saying who tested them or for what. Your database's rule, "if a lot is not listed it has not been tested", is exactly what people need to know. But it only protects them if they check, and most never visit your database before they buy.

So I built Supplement Check at BodyMath (bodymath.io). It's a free tool where anyone can search a product, brand or barcode, enter the lot number from their container, and see whether that lot was tested, under which program, and what that program covers.

I built it to be neutral on purpose: no ads, no affiliate links, no paid placements, no made-up "quality scores". It never says "certified" unless the certifier's own data confirms it, and every result links back to the official record as the source of truth.

Could BSCG provide an export or API of the certified product database? We'd need the program, brand, product, category, lot numbers, test dates, status and the link to each record.

We'll keep Certified Drug Free, Certified Quality and Certified GMP clearly separate. We'll never present ingredient or facility certification as certification of a finished product. We'll link to your records as the source of truth, and use BSCG marks only with your permission.

Would you be open to a short call? I'm happy to share a private preview.

Thanks,
Tony
BodyMath · bodymath.io · @trainbloom

---

## 5. SGS Nutrasource
**Where:** https://info.nutrasource.ca/certifications-get-certified (fill in your details; paste this into the message box)
**Subject line, if the form has one:** You publish your test results. Most shoppers never see them.
*(alt: Putting IFOS results in front of the people buying fish oil)*

Hi SGS Nutrasource Certifications team,

You do something rare: you publish the actual test results. That's the most honest thing a shopper can see, and I'd like to help more people see it. (This isn't a certification enquiry for a product of ours; it's about data access.)

Among supplements currently on the market in the NIH Dietary Supplement Label Database, more than 100 products show the IFOS mark on their label. More than 5,000 others just say "third-party tested" without saying who tested them or for what. To a shopper these look the same, even though only one comes with published, lot-specific results for content, contaminants and freshness.

So I built Supplement Check at BodyMath (bodymath.io). It's a free tool where anyone can search a product, brand or barcode and see whether it holds a current certification, what that program covers, and the measured results exactly as reported, with a link to your original report.

I built it to be neutral on purpose: no ads, no affiliate links, no paid placements, no made-up "quality scores". It never says "certified" unless the certifier's own data confirms it, and every result links back to the official report as the source of truth.

Could you provide an API or a regular export covering IFOS, IKOS, IAOS, IPRO, NutraStrong and the Creatine Verification Program? We'd need the brand, product, program, lot numbers, test dates, status and report links, and the reported results (test, value, unit, limit) if possible.

We'll show results exactly as reported, describe each program the way you publish it, and use your marks only with your permission.

Could you put me in touch with the right person? I'm happy to share a private preview.

Thanks,
Tony
BodyMath · bodymath.io · @trainbloom

---

## 6. ConsumerLab (optional)
**To:** bizdev@consumerlab.com
**Subject:** 5,000+ labels say "third-party tested." By whom?
*(alt: Supplement labels vs. reality: a free tool, and a licensing question)*

Hi ConsumerLab team,

You've spent years showing people that supplement labels and supplement contents don't always match. I'm working on the same problem from a different angle, and I'd like to explore working together.

I built Supplement Check at BodyMath (bodymath.io). It's a free, ad-free tool where anyone can search a supplement and see what independent testing evidence exists for it, who did the testing, and what it covered. More than 5,000 supplements on the market say "third-party tested" without saying who tested them or for what, and shoppers have no easy way to tell real evidence from marketing.

Do you license individual product test results (product, lot, test date, results) for display with attribution and a link to your review? We'd label them clearly as ConsumerLab test results, not as certifications, and wouldn't reproduce subscriber content without a license.

Is there someone I could talk with about terms and pricing?

Thanks,
Tony
BodyMath · bodymath.io · @trainbloom

---

## What a good reply looks like (and what to send back to us)

You're hoping for five things. Ask for any that are missing in your reply.

1. **Permission in writing** to show their certification data on your site, including commercial use.
2. **How you'll get the data:** an API key, or a file (CSV/Excel/JSON) they send or let you download regularly.
3. **What's in it.** Minimum: brand, product, flavor/variant, certification status, link to the official listing. Ideal: UPC barcodes, lot/batch numbers and test dates.
4. **How often it updates:** weekly is ideal, monthly is workable.
5. **The rules:** how they want to be credited, whether you can use their logo, and any fee.

**Then:** forward the reply (and any file or API details) to your developer or a Claude session. Connecting a source is a one-command import.

**If they say "no, just link to us":** that already works. Every product page links to their search.
**Watch out for:** paying per listing, affiliate requirements, or them wanting final say over what you display. Those conflict with "neutral, no paid placements". Negotiate or decline.
**If they ask for a call:** say yes. Have the preview link ready: https://trainbloom-calculators.vercel.app/supplement-check/
(or yourdomain/supplement-check/ once your main domain points to Vercel; www.trainbloom.com still points to Wix).
