---
'@arki/ai': patch
---

Add `tenantIndexes` to `createVectorIndex`, `vectorIndex` (Dot) and `QdrantConfig`. Each field listed gets a keyword payload index with `is_tenant: true`, so Qdrant keeps each tenant's points together and a filter on the field reads only that tenant's part. Use it for the fields that split one shared collection between organizations or workspaces.

Docs: agent guide line on the vector index names `tenantIndexes`.
no demo impact: no demo uses a shared multi-tenant collection.
