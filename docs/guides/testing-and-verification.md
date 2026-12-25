# Testing and verification

The repository has four layers of checks: behavior tests, `pkg/verify` models
with mutation gates, differential conformance for `xstate`, and benchmarks.
Run the fast checks before sending a change.

## Commands

```sh
export PATH="$HOME/.blood/bin:$PATH"

blood check                 # typecheck and sync the workspace
blood test                  # all 436 tests
blood test durable.stream   # package-specific
blood test durable.execution
blood test durable.workflow
blood test xstate
blood lint                  # lint; warnings fail the run, advice does not
blood run examples          # run all four demos + loopback HTTP round trip
blood bench -k bench_       # 29 benchmarks
```

`blood check` and `blood test` sync the workspace automatically. `blood test`
exits with status 2 when a filter matches zero tests, so check the filter name
if a package-specific run reports no tests.

## Test layout

| Package | Tests | Files |
| --- | ---: | --- |
| `durable.stream` | 56 | `engine_tests.blood` (24), `server_tests.blood` (9), `verify_tests.blood` (10), `regression_tests.blood` (13) |
| `durable.execution` | 73 | `engine_tests.blood` (22), `runtime_tests.blood` (12), `cron_tests.blood` (7), `state_tests.blood` (9), `verify_tests.blood` (12), `regression_tests.blood` (11) |
| `durable.workflow` | 20 | `workflow_tests.blood` (14), `verify_tests.blood` (5), `regression_tests.blood` (1) |
| `xstate` | 287 | `machine_tests.blood`, `engine_tests.blood`, `json_tests.blood`, `actor_tests.blood`, `verify_tests.blood`, `conformance_tests.blood` |

The total is 436 tests. `verify_tests.blood` files are test-only; `verify` is
declared as a test dependency, so library consumers do not need it at runtime.

## `pkg/verify` models and mutation gates

Each package has `pkg/verify` models with conformance SUTs over the real
implementation, broken SUTs, planted-bug mutation gates (`verify.breaks`),
honest survives, and property tests.

| Package | Model | What it covers | Planted bugs |
| --- | --- | --- | ---: |
| `durable.stream` | `StreamSpec` | create/append/close/delete/fork/producer protocol | 6 |
| `durable.stream` | `SubSpec` | claim/ack/release/fencing/lease protocol | 4 |
| `durable.execution` | `FenceSpec` | claim/heartbeat/settle/expire/reconcile/cancel | 8 |
| `durable.execution` | `ParkSpec` | park/wake/signal/cancel/take | 7 |
| `durable.execution` | `EffectSpec` | replay/divergence/failure/record-once | 4 |
| `durable.workflow` | `WfSpec` | steps/sleep/wake/divergence/version/rollback/failed/signal/cancel | 10 |
| `xstate` | `MachineModel` | statechart exploration over `Machine.step`, conformance SUT, input-driven initial snapshots, Mermaid | 3 |

All 7 models pass exhaustive safety and conformance over the real code, and
all 42 planted bugs are caught by `verify.breaks`. Property tests cover offset
round-trip/sortability, JSON flattening boundaries, glob matching, cursor
monotonicity, RFC3339 round-trip, webhook signature tamper rejection,
exponential backoff monotonic/capped behavior, park ceilings and overdue
resume, cron next-tick bounds, retry exhaustion/cap, LIFO saga rollback,
fail-fast join, definition defaults/overrides, registry round-trip, and
history steps matching recorded non-reserved effects.

## Differential conformance for xstate

`xstate/conformance_tests.blood` contains 176 differential cases whose
expected values, context, status, output, and execution traces were captured
from `xstate@6.0.0-beta.15` running under a simulated clock. The differential
harness lives outside the package in `~/.capy/work/xstate-v6-study/`.

When changing the xstate engine, run `blood test xstate` and check that the
conformance cases still pass. If you intentionally change semantics, update
the captured expectations with a clear explanation in the change.

## Adding tests

- Put behavior tests next to the package in a `*_tests.blood` file.
- Keep `verify_tests.blood` test-only; do not add `verify` as a runtime
  dependency.
- For stream/server tests, use `http.Call.Loopback` and
  `DurableStreamsApp`/`DurableStreamsExchange` to avoid sockets.
- For deterministic time, pass `now_ms` explicitly; use `std.sys.Clock.Test`
  where the HTTP layer needs a clock.
- For new `pkg/verify` models, add a conformance SUT over the real
  implementation, broken SUTs, and planted-bug gates that `verify.breaks`
  catches.
- For workflow tests, cover replay (the effect is not called again), sleep and
  signal wakeups, version/input pinning, and saga compensation order.
- For xstate tests, cover JSON round-tripping, guards/actions, actor timers,
  rejections, and Mermaid output.

## Benchmarks

`blood bench -k bench_` runs 29 benchmarks from the `benchmarks` workspace
package (Blood 0.0.21, `-O3`, Apple arm64). Highlights are in the root
[README](../../README.md#benchmarks); full tables with p95 and peak RSS are in
each package README.

## Pre-change checklist

- [ ] `blood check` passes.
- [ ] `blood test` passes (or the affected package-specific suite passes).
- [ ] `blood lint` exits 0.
- [ ] `blood run examples` still runs all four demos.
- [ ] New public APIs are documented in the package README and the matching
      guide under `docs/guides/`.
- [ ] Relative Markdown links in docs and skills resolve.
