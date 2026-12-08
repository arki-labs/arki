---
'@arki/testing': minor
'@arki/auth': patch
---

The shared test containers now reach Vitest workers. `setupGlobalTestContainers` puts their addresses in `process.env` (`ARKI_TEST_POSTGRES_URL`, `ARKI_TEST_REDIS_URL`) instead of on `globalThis`, which worker processes never see; `POSTGRES_GLOBAL_KEY` and `REDIS_GLOBAL_KEY` are replaced by `POSTGRES_URL_ENV_KEY` and `REDIS_URL_ENV_KEY`. Before, every test file started its own Postgres and Redis. The integration tester gives each test file its own database and Redis namespace in the shared containers, so files stay as isolated as before.
