# state/certifications/

One JSON snapshot per certification source (`<source-id>.json`), written only by
`node cli.mjs import <source> <file>` from data received under an authorization (data-sharing agreement,
licence, API terms). Empty until a registry grants access: see `../../../docs/source-availability.md`.

Each snapshot keeps every record the source has ever listed, with `firstSeen`, `lastSeen`, `sourceStatus`
(`listed` | `missing` | `not_listed`) and a short change history, so certifications are never silently deleted and
the git history is an audit trail. Do not edit by hand; re-import instead.
