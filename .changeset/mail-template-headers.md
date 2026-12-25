---
'@arki/mail': patch
---

A template can take `headers: (data, context) => ({ ... })`: headers built from the input, such as a per-recipient `List-Unsubscribe`. They are merged over `defaults.headers`.
