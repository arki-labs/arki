# Errors and codes

Every managed phase (`configure`, `boot`, `start`, `stop`, `dispose`) returns a typed failure from `@arki/failure`. Check `isFailure(...)` before you read the result.

## Which code do I see?

Match on `code`. Every code is dotted (`dot.*`), stable and never reused. You see it:

- as the `.code` of a returned failure, and in the `error.code` field of the `dot` command's `arki.cli/1` JSON output. Example: `dot.app_not_found`;
- as the `.code` of a thrown `DotLifecycleError`, `FeatureError` or `DotManifestError`. Example: `dot.provider_mounted_later`;
- as the `.code` of the `DotUnitError` that `dotVite` throws to fail `vite build`: `dot.vite_build_failed`. Vite moves it to `pluginCode`. Its `cause` is the Dot failure;
- as the `code` of a diagnostic issue (`app.diagnostics`, `dot explain`, `dot doctor`).

A kernel error message also starts with a **search id** such as `[ARKI_DOT_E020]`. The table below lists it next to each code. Use it to search the docs. Never compare it in code: match on `code`.

A kernel mistake such as wiring units in the wrong order returns `failure.unexpected_defect` whose `cause` is the kernel error, for example `{ code: 'dot.provider_mounted_later' }`. The cause is private, so the JSON output of `dot doctor` shows `failure.unexpected_defect` and `data: null`. Read the cause in process, or read the message in `dot explain`.

Static declaration helpers (`defineFeature(...)`, the manifest builder) can still throw outside a managed phase. The `dot` command catches them while it loads your app. Exit codes: `0` ok, `1` bug, `2` usage, `3` a returned failure.

## Codes

Classes: `DotLifecycleError` (lifecycle), `FeatureError` (feature declarations), `DotManifestError` (manifest).

| Code (search id)             | Class               | Meaning                                                                                       | Fix                                                    |
| ---------------------------- | ------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `dot.action_not_exposed` | Failure value | The adapter is not exposed by the action. | Use a declared binding. |
| `dot.action_principal_required` | Failure value | No authenticated principal attestation. | Authenticate credentials and expiry at the adapter. |
| `dot.action_approval_required` | Failure value | No invocation approval attestation. | Verify caller, action and input approval at the adapter. |
| `dot.env_vault_write_unconfirmed` | Failure value | A 1Password create or edit was attempted without a confirmed result. | Read the provider item before retrying; a repeated push rereads the vault and accepts a matching key. |
| `dot.preflight_failed`       | Failure value       | Managed preflight failed; `.error.data` contains `app`, `migrations`, `report` and `failure`. | Fix the reported lifecycle failure; exit code is 3.    |
| `dot.lazy_closed`            | Failure value       | A lazy handle is used after its owner closed.                                                 | Obtain a handle from a live owner.                     |
| `dot.runtime_replaced`       | Failure value       | HMR replaced this runtime.                                                                    | Use the current module.                                |
| `dot.runtime_release_failed` | Failure value       | Previous ownership was not safely released.                                                   | Resolve disposal before starting another owner.        |
| `dot.configure_async` (`ARKI_DOT_E001`) | `DotLifecycleError` | `configure` returned a Promise.                                                               | Make `configure` synchronous; do async work in `boot`. |
| `dot.configure_failed` (`ARKI_DOT_E002`) | `DotLifecycleError` | `configure` threw.                                                                            | Fix the unit's config or its `configure` hook.       |
| `dot.boot_failed` (`ARKI_DOT_E003`) | `DotLifecycleError` | `boot` threw. Booted units were rolled back.                                                | Read `unit` and `cause`; fix that `boot` hook.       |
| `dot.start_failed` (`ARKI_DOT_E004`) | `DotLifecycleError` | `start` threw.                                                                                | Read `unit` and `cause`; fix that `start` hook.      |
| `dot.stop_failed` (`ARKI_DOT_E005`) | `DotLifecycleError` | One or more `stop` hooks threw.                                                               | Read `failures`; each names the unit.                |
| `dot.dispose_failed` (`ARKI_DOT_E006`) | `DotLifecycleError` | One or more `dispose` hooks threw.                                                            | Read `failures`; each names the unit.                |
| `dot.reuse_after_dispose` (`ARKI_DOT_E007`) | `DotLifecycleError` | The app was reused after `dispose()`.                                                         | Build a fresh app instance.                            |
| `dot.reuse_after_failure` (`ARKI_DOT_E008`) | `DotLifecycleError` | The app was reused after a failed lifecycle.                                                  | Build a fresh app instance.                            |
| `dot.duplicate_unit` (`ARKI_DOT_E011`) | `DotLifecycleError` | A unit was registered twice.                                                                | Remove the second mount, or `rename` it.            |
| `dot.unsatisfied_need` (`ARKI_DOT_E012`) | `DotLifecycleError` | A need no unit provides (erased or JS graphs).                                              | Mount the provider before its consumer.                |
| `dot.service_collision` (`ARKI_DOT_E013`) | `DotLifecycleError` | A wire key is provided twice.                                                                 | `rename` one provider.                                 |
| `dot.reserved_service_key` (`ARKI_DOT_E014`) | `DotLifecycleError` | A key uses the reserved `$` prefix.                                                           | Rename the key.                                        |
| `dot.hook_timeout` (`ARKI_DOT_E015`) | `DotLifecycleError` | A hook ran past `hookTimeoutMs`.                                                              | Pass `$signal` to the hook's I/O, or raise the budget. |
| `dot.duplicate_action` (`ARKI_DOT_E016`) | `DotLifecycleError` | Two actions in one binding share an id.                                                       | Give each action its own id.                           |
| `dot.action_meta_not_json` (`ARKI_DOT_E017`) | `DotLifecycleError` | Action `meta` is not plain JSON.                                                              | Keep `meta` JSON-safe.                                 |
| `dot.duplicate_logging` (`ARKI_DOT_E018`) | `DotLifecycleError` | More than one logging unit.                                                                 | Keep one `log()`.                                      |
| `dot.capability_ring` (`ARKI_DOT_E019`) | `DotLifecycleError` | Needs and provides form a ring.                                                               | Move the shared piece into a third unit.               |
| `dot.provider_mounted_later` (`ARKI_DOT_E020`) | `DotLifecycleError` | A provider is mounted after its consumer.                                                     | Mount the provider first.                              |
| `dot.action_not_amendable` (`ARKI_DOT_E021`) | `DotLifecycleError` | `$describeAction` named an action the unit may not amend.                                   | Describe only your own actions.                        |
| `dot.duplicate_router_key` (`ARKI_DOT_E022`) | `FeatureError`      | Two routers use the same key.                                                                 | Rename one key.                                        |
| `dot.duplicate_repo_key` (`ARKI_DOT_E023`) | `FeatureError`      | Two repos use the same key.                                                                   | Rename one key.                                        |
| `dot.duplicate_slice_key` (`ARKI_DOT_E024`) | `FeatureError`      | Two slices use the same key.                                                                  | Rename one key.                                        |
| `dot.missing_slices` (`ARKI_DOT_E025`) | `FeatureError`      | A feature has no slices.                                                                      | Add at least one slice.                                |
| `dot.missing_capability` (`ARKI_DOT_E026`) | `FeatureError`      | A handle is missing from the services bag.                                                    | Mount the provider; check the gateway's needs.         |
| `dot.key_collision` (`ARKI_DOT_E027`) | `FeatureError`      | A feature key collides with another slot or a reserved name.                                  | Rename the alias or key.                               |
| `dot.unknown_override` (`ARKI_DOT_E028`) | `FeatureError`      | `override()` named a key no infra unit provides.                                            | Override a key the feature's infra provides.           |
| `dot.contract_owner` (`ARKI_DOT_E029`) | `FeatureError`      | `routerFor()`: an app-contract key has zero or several owners.                                | Give each key exactly one feature.                     |
| `dot.contract_not_mounted` (`ARKI_DOT_E030`) | `FeatureError`      | `routerFor()`: a feature's contract is not mounted in the app contract.                       | Mount it in the app contract.                          |
| `dot.rpc_meta_not_json` (`ARKI_DOT_E031`) | `FeatureError`      | `rpc()`: a procedure's contract `meta` is not plain JSON.                                     | Keep contract `meta` JSON-safe.                        |
| `dot.manifest_not_json` (`ARKI_DOT_E032`) | `DotManifestError`  | Manifest data is not plain JSON.                                                              | Pass plain JSON only.                                  |
| `dot.unit_on_wrong_side` (`ARKI_DOT_E033`) | `DotLifecycleError` | A unit is mounted on the wrong side (an entrypoint in `.infra()`, or an infra or feature unit in `.entrypoints()`). | Mount infra with `.infra(...)`, entrypoints with `.entrypoints(...)`. |
| `dot.domain_service_not_above` (`ARKI_DOT_E034`) | `FeatureError`      | A feature needs `domainService(fn)` its parent does not declare above `.features()`, or it is top-level. | Declare `fn` in the parent's `.domainServices()`; need it from a child only. |
| `dot.step_order` (`ARKI_DOT_E035`) | `FeatureError`      | `.domainServices()` ran twice, or after `.features()`, `.usecases()` or `.provides()`.     | Call it once, right after `.infra()`.                  |

Search ids `ARKI_DOT_E009` and `ARKI_DOT_E010` are retired.

The `dot` command also returns `dot.*` codes such as `dot.app_not_found` and `dot.doctor_failed`. See the [agent guide](./agent-guide.md#errors) and [the `dot` command](./cli.md).
