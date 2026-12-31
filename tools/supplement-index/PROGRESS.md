# The 38: where things stand
Order: `expansion-order.json`. Steps per supplement: R researcher, V blind reviewer + checks, F fixer (the researcher), S second reader. A step is done when its file exists and `validate.py` says OK:
R `data/<slug>.json` + `copy/<slug>.json`; V `reviews/<slug>.json` + `checks/<slug>.json`; F `resolutions` in the review and `status: reviewed`; S `decisions` in the check.
Run `python3 progress.py` for the table. Next after S for all: build-site, tests, Examine comparison (Tony's PDF, not in the repo), grade review page, Tony's approval. Nothing goes live before that.
