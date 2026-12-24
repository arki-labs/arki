---
'@arki/ui': patch
---

A modal `Sheet` opened from inside another sheet now makes the parent sheet's content `inert` too, not only the page. Before, Tab and a screen reader's cursor could leave the inner sheet for the sheet underneath, because the inner sheet's portal sits inside the parent's portal. Closing either sheet, in either order, frees exactly what it held.

no docs impact: the sheet's docs already say a modal sheet holds the reader; this makes it true for nested sheets.
no demo impact: the demos open no sheet from a sheet.
