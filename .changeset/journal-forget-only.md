---
'@arki/journal': patch
---

`journal.forget(db, entity, id, { only })` erases only the events `only` answers `true` for, such as the ones one person wrote in a conversation many people write to. The other events keep their data. Without `only`, `forget` works as before. The new type `ForgetOptions` names the fourth argument.
