---
'@arki/fs': patch
---

`glob` now needs 15.0.14 or newer. Older 15.0.x releases have known advisories (GHSA-ph72-6qx5-m2gq, GHSA-w4g8-mp59-hhc3), and the minimatch they pull in has GHSA-69rp-mmxg-f33g and GHSA-p9q2-3w37-w9wr.

no docs impact: a dependency floor only, the API is unchanged.
no demo impact: a dependency floor only.
