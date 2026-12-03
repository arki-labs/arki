---
'@arki/content': patch
---

`parseFeed` keeps the child elements of an extension element. `FeedExtension` gains an optional `children` field (extension elements by name), present only when the element has child elements. A YouTube channel feed's `media:group` now gives its `media:description` and `media:thumbnail`, which were dropped before. `generateFeed` writes `children` back out and declares the namespaces of nested names, so a parse and generate round trip keeps them.

no docs impact: the field is documented on the `FeedExtension` type; the guides do not describe extension parsing.
no demo impact: no demo reads feed extensions.
