---
'@arki/payments': minor
---

An app can erase a person and keep their refunds. `refunds.requested_by` may now be null, so a `Refund` row's `requestedBy` is `UserId | null`. The new `forgetRefundUser` journal command empties every `requestedBy`, `approvedBy` and `rejectedBy` that names the person, on up to `limit` refunds a run, and answers `{ forgotten, remaining }`. Each changed refund gets one `RefundUserForgotten` event.

Upgrade: docs/upgrades/0.8.0-to-0.9.0.md
