# Testing and verification

The repository has five layers of checks: behavior tests, `pkg/verify` models
with mutation gates, external Stately model checks, differential conformance
for `xstate`, and benchmarks.
Run the fast checks before sending a change.

## Commands

```sh
export PATH="$HOME/.blood/bin:$PATH"

blood check                 # typecheck and sync the workspace
blood test                  # all 534 workspace tests
blood test durable.stream   # package-specific
blood test durable.execution
blood test durable.workflow
blood test durable.actors
blood test durable.host
blood test durable.sql
blood test durable.deploy
blood test parity
blood test xstate
blood lint                  # lint; warnings fail the run, advice does not
blood run examples          # run all five demos + loopback HTTP round trip
blood bench -k bench_       # 32 benchmarks
```

`blood check` and `blood test` sync the workspace automatically. `blood test`
exits with status 2 when a filter matches zero tests, so check the filter name
if a package-specific run reports no tests.

## Test layout

| Package | Tests | Files |
| --- | ---: | --- |
| `durable.stream` | 143 | `engine_tests.blood`, `durable_io_tests.blood`, `server_tests.blood`, `verify_tests.blood`, `regression_tests.blood`, `ws_tests.blood` |
| `durable.execution` | 104 | `engine_tests.blood`, `runtime_tests.blood`, `cron_tests.blood`, `state_tests.blood`, `verify_tests.blood`, `regression_tests.blood` |
| `durable.workflow` | 20 | `workflow_tests.blood`, `verify_tests.blood`, `regression_tests.blood` |
| `durable.actors` | 68 | `actors_tests.blood`, `rivet_tests.blood`, `verify_tests.blood` |
| `durable.host` | 21 | `host_tests.blood` (14), `llm_tests.blood` (7) |
| `durable.sql` | 5 | `sql_tests.blood` (5) |
| `durable.deploy` | 5 | `deploy_tests.blood` (5) |
| `xstate` | 290 | `machine_tests.blood`, `engine_tests.blood`, `json_tests.blood`, `actor_tests.blood`, `parity_tests.blood`, `verify_tests.blood`, `conformance_tests.blood` |
| `parity` | 4 | `contract_tests.blood` |

The workspace run reports 534 tests. Package runs can include shared tests, so
package counts do not sum to that figure. `verify_tests.blood` files are
test-only; `verify` is declared as a test dependency, so library consumers do
not need it at runtime.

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
| `durable.actors` | `ActorSpec` | idle/waiting/blocked, FIFO queue, read-only cache, blocked refusal, cancel, retry/schema/schedule properties | 6 |
| `xstate` | `MachineModel` | statechart exploration over `Machine.step`, conformance SUT, input-driven initial snapshots, Mermaid | 3 |

All 8 models pass exhaustive safety and conformance over the real code, and
all 48 planted bugs are caught by `verify.breaks`. Property tests cover offset
round-trip/sortability, JSON flattening boundaries, glob matching, cursor
monotonicity, RFC3339 round-trip, webhook signature tamper rejection, durable
writer/reader round-trip across batch boundaries, actor call/idempotency,
FIFO queue/cancel drain order, retry schedules and budget bounds, handler
retry traces, refined schema bounds, schedule tick/cancel counts, exponential
backoff monotonic/capped behavior, park ceilings and overdue resume, cron
next-tick bounds, retry exhaustion/cap, LIFO saga rollback, fail-fast join,
definition defaults/overrides, registry round-trip, history steps matching
recorded non-reserved effects, and the XState breaker reference model on
random event traces.

## External Stately models and live HTTP checks

`verification/` holds the external Stately model-checker inputs, a real Blood
XState trace, the live HTTP script, and the live host script:

```sh
sh verification/check.sh
blood build examples_server.main -o /tmp/bloody_server_test
/tmp/bloody_server_test &                  # listen on 127.0.0.1:8080
bash verification/live-http.sh
blood build examples_host.main -o /tmp/bloody_host_test
/tmp/bloody_host_test &                    # listen on 127.0.0.1:8081
BASE=http://127.0.0.1:8081 bash verification/live-host.sh
```

`verification/actors` checks actor lifecycle, queue, cache, and blocked
invariants. `verification/xstate` checks the breaker machine and conforms the
7-step recovery trace produced by the Blood engine. `live-http.sh` exercises
114 real HTTP checks: streams, conditional reads, JSON mode, producers,
sequencing, forks, delete, close, limits, errors, long-poll, binary SSE, live
SSE, subscriptions, claims, acks, and JWKS. `live-host.sh` runs 44 checks
against the host server: actor calls, views, history, idempotency, promises,
webhooks, resume, actor-scoped streams, and error routes. See
[`verification/README.md`](../../verification/README.md).

## Live comparison

The repository was compared live against the upstream references on
2026-12-28:

- **Durable Streams conformance:** the official
  `@durable-streams/server-conformance-tests@0.3.7` suite ran against the
  Blood server and the upstream `@durable-streams/server@0.3.9` reference
  server. Both runs passed 332 tests with 6 skipped (exit 0). The 6 skipped
  tests are the opt-in reserved subscription API checks; the run did not set
  `subscriptions: true`. Commands and timeouts are in
  [`verification/README.md`](../../verification/README.md#live-comparison).
- **XState differential:** `verification/xstate_live_diff.mjs` ran all 176
  cases from `xstate/conformance_tests.blood` against live
  `xstate@6.0.0-beta.15` under a simulated clock. Result: 176 passed, 0 failed.
- **Upstream docs:** the Rivet actor docs, Blood for Golem book, Durable
  Streams `PROTOCOL.md`, and the `xstate@6.0.0-beta.15` package's bundled
  `docs/` directory were compared on the same date. The public
  `https://stately.ai/docs/xstate` page rendered v5 docs on that date, so the
  beta.15 package docs are the version-specific reference.

## Differential conformance for xstate

`xstate/conformance_tests.blood` contains 176 differential cases whose
expected values, context, status, output, and execution traces were captured
from `xstate@6.0.0-beta.15` running under a simulated clock. The live
harness is [`verification/xstate_live_diff.mjs`](../../verification/xstate_live_diff.mjs).

When changing the xstate engine, run `blood test xstate` and check that the
conformance cases still pass. If you intentionally change semantics, update
the captured expectations with a clear explanation in the change.

## Adding tests

- Put behavior tests next to the package in a `*_tests.blood` file.
- Keep `verify_tests.blood` test-only; do not add `verify` as a runtime
  dependency.
- For stream/server tests, use `http.Call.Loopback` and
  `DurableStreamsApp`, or `DurableStreamsShared.New` with
  `DurableStreamsExchange`, to avoid sockets.
- For deterministic time, pass `now_ms` explicitly; use `std.sys.Clock.Test`
  where the HTTP layer needs a clock.
- For new `pkg/verify` models, add a conformance SUT over the real
  implementation, broken SUTs, and planted-bug gates that `verify.breaks`
  catches.
- For workflow tests, cover replay (the effect is not called again), sleep and
  signal wakeups, version/input pinning, and saga compensation order.
- For actor tests, cover replay, FIFO queueing, waits, promises, snapshots,
  read-only guards, cache invalidation, durable retry, schedules, cron leases
  and timezones, lazy fork copies, transactions, dispatch, step save points,
  idempotency, workflow attempt counting, bundle saves, legacy snapshot load,
  and file recovery.
- For host tests, use `http.call_exchange` with `ActorHost.New`,
  `HostExchange`, `DurableStreamsShared.New`, `http.Client.Stub`,
  `ToolExecutor.Empty` (or a test `ToolExecutor` layer),
  `HostWorkflowHandler.Empty` (or a test workflow layer), `std.sys.Clock.Test`,
  `std.sys.MemFs`, and `std.tasks.Tasks = std.tasks.Tasks.Deterministic`.
  Cover actor calls, views, history, idempotency, auth,
  tick/fork/delete, workflow start/resume/signal/queue/history/inspect routes
  and workflow event projection, restart reload, webhooks, actor-scoped stream auth and
  projection, session replay/divergence/steer/abort/child spawn/SQLite mirror
  repair, bounded history and steer caps, bounded abort slots and flag pruning,
  bounded SQLite turn mirror, multi-batch projection drain, schedule helper
  caps and actor bucket cleanup, and legacy agent turn replay. Cover LLM helpers and the session tool loop
  with `http.Client.Stub` and `ClientStubCtrl` route switching. Do not
  pre-create an actor stream as `text/plain` when you expect JSON event
  projection on the same path.
- For SQL tests, use `std.sys.MemFs` with `std.sys.Clock.Live`; cover path
  safety, CRUD, typed rows, actor isolation, migrations and journaled step
  replay.
- For deploy tests, parse inline YAML strings, check listen parsing and plan
  validation, and run CLI plan/dry-run/deploy against `std.sys.MemFs` with
  `std.sys.Clock.Test`.
- For xstate tests, cover JSON round-tripping, guards/actions, actor timers,
  rejections, and Mermaid output.
- For parity tests, cover parsing, validation, fingerprint stability, drift
  and malformed contracts.

## Benchmarks

`blood bench -k bench_` runs 32 benchmarks from the `benchmarks` workspace
package (Blood 0.0.25, `-O3`, Apple arm64), including three actor benchmarks:
`bench_actor_memory_action`, `bench_actor_file_autosave`, and
`bench_actor_workflow_step`. Highlights are in the root
[README](../../README.md#benchmarks); full tables with p95 and peak RSS are in
each package README.

## Pre-change checklist

- [ ] `blood check` passes.
- [ ] `blood test` passes (or the affected package-specific suite passes).
- [ ] `blood lint` exits 0.
- [ ] `blood run examples` still runs all five demos; `examples_rivet_live`,
      `examples_server`, `examples_host`, and `examples_golem` build.
- [ ] New public APIs are documented in the package README and the matching
      guide under `docs/guides/`.
- [ ] Relative Markdown links in docs and skills resolve.
