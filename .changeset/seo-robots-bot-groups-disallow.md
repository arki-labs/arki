---
'@arki/seo': patch
---

`renderRobotsTxt` now repeats the `disallow` paths in every named bot group (GPTBot, Bingbot and the rest). A crawler obeys only the group that names it, so those bots were free to crawl `/api/` and `/auth/`.
