# Benchmarks

## When does the overhead matter?

Almost never. A policy adds a few microseconds to a call: the benchmarks below measure that on a call that returns at once, and on a call that waits 1 ms. The calls these policies guard, to a network service, an AI provider or a database, take milliseconds to seconds, so the policy costs well under one percent of the call it protects. The one case to think about is a hot loop over an in-memory function, where the policy can cost more than the work. There, wrap the loop, not each iteration.

<!-- bench:start -->


The cost of wrapping a call that succeeds, with `@arki/resilience`, against cockatiel (which it wraps), p-retry and opossum, and a bare `await fn()` for scale. These are the three libraries most often reached for to retry, break a circuit or time out in Node.

Node v22.13.1 on Apple M2 Max, 2026-10-13. Median time per operation, lower is better.

## Retry wrapper

| Library                                                    | Time / op | vs fastest |
| ---------------------------------------------------------- | --------: | ---------: |
| @arki/resilience createRetryPolicy() + withResilience()    |   1.21 µs |      9.66× |
| @arki/resilience withRetry() (builds the policy each call) |  875.0 ns |      7.00× |
| cockatiel retry().execute() (used directly)                |  375.0 ns |      3.00× |
| p-retry pRetry(fn, { retries: 3 })                         |  667.0 ns |      5.34× |
| plain await fn()                                           |  125.0 ns |    fastest |

## Circuit breaker

| Library                                                          | Time / op | vs fastest |
| ---------------------------------------------------------------- | --------: | ---------: |
| @arki/resilience createCircuitBreakerPolicy() + withResilience() |  334.0 ns |      4.02× |
| cockatiel circuitBreaker().execute() (used directly)             |  292.0 ns |      3.52× |
| opossum new CircuitBreaker(fn, { timeout: false }).fire()        |  875.0 ns |     10.54× |
| plain await fn()                                                 |   83.0 ns |    fastest |

## Timeout wrapper

| Library                                                               | Time / op | vs fastest |
| --------------------------------------------------------------------- | --------: | ---------: |
| @arki/resilience createTimeoutPolicy() + withResilience()             |   6.67 µs |     80.33× |
| @arki/resilience withTimeout() (builds the policy each call)          |   6.42 µs |     77.31× |
| cockatiel timeout().execute() (used directly, aggressive)             |   4.25 µs |     51.20× |
| opossum new CircuitBreaker(fn, { timeout }).fire() (breaker included) |   1.17 µs |     14.05× |
| Promise.race + setTimeout (hand-rolled)                               |  958.0 ns |     11.54× |
| plain await fn()                                                      |   83.0 ns |    fastest |

## Combined: retry + circuit breaker + timeout

The preset an application would use for an external API call. The p-retry + opossum row composes the two libraries by hand to cover all three jobs.

| Library                                                 | Time / op | vs fastest |
| ------------------------------------------------------- | --------: | ---------: |
| @arki/resilience externalApiPolicy + withResilience()   |   5.04 µs |     60.75× |
| cockatiel wrap(retry, breaker, timeout) (used directly) |   4.54 µs |     54.72× |
| p-retry around an opossum breaker with timeout          |   1.50 µs |     18.07× |
| plain await fn()                                        |   83.0 ns |    fastest |

Read the rows with the contracts in mind:

- Every call succeeds on the first try. The numbers show the overhead on a healthy call, not behaviour under failure: how fast a breaker opens, how backoff spaces retries, and what happens to in-flight calls are not measured here.
- Policies are built once and reused, which is how `@arki/resilience` expects them to be used. The `withRetry()` and `withTimeout()` rows build a new policy on every call (that is how those helpers work), so they include construction.
- `@arki/resilience` defaults match cockatiel here (3 attempts, exponential backoff, a breaker that opens on 5 consecutive failures, an aggressive timeout), and the cockatiel rows use the same values. opossum counts failures in a rolling window and keeps statistics, p-retry only retries, and opossum has no separate timeout policy, so those rows do different amounts of work.
- The bare `await fn()` row is a floor, not a rival: it is what a call costs with no protection.

Reproduce with `bun run bench` in the package directory; regenerate this section with `bun run bench --write-readme`.
<!-- bench:end -->

