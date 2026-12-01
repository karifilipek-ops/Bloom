# imports/

Drop zone for certification data files received under an authorization (a data-sharing agreement, licence or
written permission). Files here are not committed: they may contain data we may use but not redistribute in
raw form. `node cli.mjs import <source> imports/<file>` validates a file and merges it into the committed,
normalized snapshot in `state/certifications/<source>.json`.

Never put data here that was scraped or copied from a registry's website without permission.
