---
'@arki/string': patch
---

The fallback grapheme scanner (used where `Intl.Segmenter` is missing, such as Hermes) now follows the Unicode 18 Indic conjunct rule GB9c exactly. Before, it ended a conjunct at a keycap, a tag character, a variation selector, an emoji modifier or a mark with combining class 0 (such as an anusvara). Unicode 18 counts all of these as `InCB=Extend`. So Devanagari KA, VIRAMA, a keycap and TA are now one grapheme, as `Intl.Segmenter` on Unicode 18 says. The scanner also used to guess consonants and linkers from scripts. It joined a virama to an independent vowel and to Gurmukhi letters, and it missed scripts such as Javanese. The `Indic_Conjunct_Break` Linker and Consonant sets are now copied from Unicode 18 data, because JavaScript has no property escape for them.

no docs impact: the README already says the fallback follows Unicode 18.
no demo impact: no demo text uses Indic conjuncts with these marks.
