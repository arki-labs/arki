---
'@arki/auth': patch
---

The `members` table made by `createWorkspaceTables` now has an index on `(organization_id, user_id)`. Looking up one person's membership in a workspace no longer scans the table. Apps that use these tables get a new index in their next generated migration.
