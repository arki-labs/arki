---
'@arki/ui': patch
---

A modal `Sheet` now holds the reader. While it is open, the page behind it is `inert` (Tab, a screen reader's cursor and the pointer cannot reach it) and the popup carries `aria-modal="true"`. Closing frees the page before focus returns to the opener; a sheet opened from a sheet keeps the page inert until both close. `modal={false}` and `'trap-focus'` sheets leave the page as it was.
