---
'@arki/ui': patch
---

`DialogContent` takes an `overlay` option. Pass props for the overlay (`overlay={{ className: 'bg-black/10' }}`, merged over the default `bg-black/50`) or `overlay={false}` to render no overlay. A dialog that previews the page behind it no longer needs app CSS aimed at `data-slot="dialog-overlay"`. Without the option the dialog renders exactly as before. The agent guide names the option under "Open a dialog from a button".

no demo impact: no demo changes how a dialog dims the page.
