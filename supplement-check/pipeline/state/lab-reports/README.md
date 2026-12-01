# state/lab-reports/

One JSON file per laboratory report reviewed by BodyMath. The format, and the rule that only reports
authenticated with the issuing lab (`lab_confirmed` or `lab_portal_verified`) change a product's status, are
documented at the top of `../../adapters/lab-reports.mjs`. `node cli.mjs check` validates every file.

Checklist before adding a report:
- The report names the product (and ideally the lot) and comes from an ISO/IEC 17025-accredited lab whose scope
  covers the methods used. Record the accreditation number.
- Authenticity confirmed with the lab directly or through its verification portal (a PDF alone is not enough).
- Record who commissioned the test and where the sample came from.
- Copy values, units, LOD/LOQ and limits exactly as reported; cite where each limit comes from.
- Only publish report contents you have permission to republish; otherwise record results and link to the source.
