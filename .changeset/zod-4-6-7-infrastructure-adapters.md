---
'@arki/admin': patch
'@arki/auth': patch
'@arki/dot': patch
'@arki/db': patch
'@arki/journal': patch
'@arki/http': patch
'@arki/live': patch
'@arki/lock': patch
'@arki/mail': patch
'@arki/queue': patch
'@arki/schedule': patch
'@arki/resilience': patch
'@arki/tanstack-start': patch
'@arki/testing': patch
---

Zod moves to 4.6.7. 4.6.5 has CVE-2023-54404 (GHSA-mrhx-c7xc-m3w5): validating an oversized constrained collection can exhaust memory. Every library pins the same exact version, so apps get one Zod copy. No docs impact: no API changed. No demo impact: demos take the same catalog.
