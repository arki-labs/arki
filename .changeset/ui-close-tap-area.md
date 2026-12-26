---
'@arki/ui': patch
---

`DialogContent` and `SheetContent` give their Close button a 44 px square tap area on screens narrower than 768 px. A negative margin takes the padding back, so the 16 px icon stays where it was. Wider screens are unchanged.

no docs impact: the Close button's props and markup are unchanged; only its tap area on phones grows.
no demo impact: the demos show the same button in the same place.
