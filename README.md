# bloody-durable

Reusable durable-execution packages in pure Blood (0.0.21), built on Blood's
standard library and the first-party `http` package. No Rust, C, or FFI.

| Package | What it is | Tests | Verify models | Benchmarks |
| --- | --- | ---: | --- | ---: |
| [`durable.stream`](durable/stream/README.md) | Durable Streams protocol engine, live SSE HTTP server layers and typed client | 56 | 2 (`StreamSpec`, `SubSpec`), 10 planted bugs | 7 |
| [`durable.execution`](durable/execution/README.md) | Runs, leases, generation fences, retries, parks, signals, cron, journal and runtime | 73 | 3 (`FenceSpec`, `ParkSpec`, `EffectSpec`), 19 planted bugs | 12 |
| [`durable.workflow`](durable/workflow/README.md) | Rivet-workflows-shaped API: definitions, registry, actions, `run(ctx)`, replay, saga rollback, history | 20 | 1 (`WfSpec`), 10 planted bugs | 6 |
| [`xstate`](xstate/README.md) | Blood-native XState v6 core: statechart engine, JSON machines, deterministic actor system, verify model, Mermaid | 287 | 1 (`MachineModel`), 3 planted bugs | 4 |

All 436 tests pass, all 7 `pkg/verify` models pass exhaustive safety and
conformance over the real code, and all 42 planted bugs are caught by
`verify.breaks`.

## Documentation

- [Documentation hub](docs/README.md) — start here for all guides and
  references.
- [Getting started](docs/guides/getting-started.md) — install, run the
  workspace, and choose a package.
- [Durable streams](docs/guides/durable-streams.md),
  [durable execution](docs/guides/durable-execution.md),
  [durable workflows](docs/guides/durable-workflows.md), and
  [XState](docs/guides/xstate.md) — package guides.
- [Rivet mapping](docs/guides/rivet-mapping.md) — Rivet concepts and guide
  topics translated to these Blood APIs.
- [Recipes](docs/guides/recipes.md) — workflows, approvals, cron, SSE,
  webhooks, recovery, and statecharts.
- [Testing and verification](docs/guides/testing-and-verification.md) — test
  layout, `pkg/verify` models, mutation gates, and pre-change checks.
- [Skills](skills/README.md) — repo-local agent skills for the umbrella
  package and each package.

## Quick start

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood lint
blood bench -k bench_
blood run examples
blood build examples_server -o ./durable-server
```

`blood run examples` runs the four package demos plus a loopback HTTP
client/server round trip. `durable-server` serves the Durable Streams HTTP
protocol on `127.0.0.1:8080` (in-memory engine) with live SSE via
`DurableStreamsExchange` and `http.serve_exchange`; try
`curl -N 'http://127.0.0.1:8080/demo?offset=now&live=sse'`.

## Packages

### durable.stream

The Durable Streams protocol: create (idempotent, config-checked, fork),
append (idempotent producers, epoch fencing, sequence gaps, `Stream-Seq`),
close, soft delete with cascade GC, head, catch-up/long-poll/SSE reads, live
SSE per protocol §5.8 (connect at tail, data+control on appends, closure,
~60 s reconnect deadline, forked streams, binary base64), JSON mode
flattening, TTL expiry, opaque sortable offsets and cursors, plus the `__ds`
subscription control plane (glob stream sets, claim/ack/release with
generation fencing and lease expiry, Ed25519-signed webhooks with retry and
auto-ack, JWKS). Ships an in-memory and file-backed engine, an `http.App`
server layer (`DurableStreamsApp`), a streaming `http.Exchange` layer
(`DurableStreamsExchange`) for live SSE, and a typed `Client` over
`http.Call`.

See [durable/stream/README.md](durable/stream/README.md) and the
[durable streams guide](docs/guides/durable-streams.md).

### durable.execution

Durable execution primitives: an 18-edge run/effect state machine, leases and
generation fences, fixed/exponential backoff and retry planning, parks
and latched signals, 5-field cron parsing and tick planning, a journal with
atomic snapshots and per-run `durable.stream` journal streams, crash recovery
from snapshot or stream log, idempotent journaled effects with replay
divergence detection, a `RunCtx` runtime (`step`, `step_retry`, `park`,
`signal`, `await_signal`, `set_state`), `execute_run` / `tick` / `recover`,
LIFO saga rollback planning, joins, guarded starts and continue-as-new.

See [durable/execution/README.md](durable/execution/README.md) and the
[durable execution guide](docs/guides/durable-execution.md).

### durable.workflow

A Rivet-workflows-shaped layer over `durable.execution`: `WorkflowDef` with
version/attempts/retry, a `Registry` of workflows and external actions,
`WfCtx` (`step`, `try_step`, `step_retry`, `action`, `sleep`, `wait_for`,
`signal`, `state`, `set_state`, `rollback_checkpoint`, `compensate`), replay
from journaled effects, version and input pinning, persisted state, LIFO saga
compensation on terminal failure, `query_workflow`, `workflow_history`,
`cancel_workflow`, `signal_workflow`, `invoke_action` and `join_workflows`.

See [durable/workflow/README.md](durable/workflow/README.md) and the
[durable workflows guide](docs/guides/durable-workflows.md).

### xstate

A Blood-native port of the core XState v6 statechart semantics: a pure
statechart engine (`Machine.initial`, `Machine.step`, `Machine.check`,
`Machine.can`, `Machine.matches`, `Machine.to_mermaid`), JSON machine
definitions (`machineFromJSON` / `machineToJSON`), a deterministic host-driven
`ActorSystem` with spawn/invoke, mailboxes, virtual timers, `sendTo`, `emit`,
`stop`, and recorded effects, plus a test-only `pkg/verify` `MachineModel`.
Covers compound/parallel/final/history/choice states, guards, actions, context,
delays, `after`, `timeout`, `invoke`, `route`, rejections, and 176 differential
cases captured from `xstate@6.0.0-beta.15`.

See [xstate/README.md](xstate/README.md) and the
[XState guide](docs/guides/xstate.md).

## Verification

Each package has `pkg/verify` models with conformance SUTs over the real
implementation, broken SUTs, planted-bug mutation gates (`verify.breaks`),
honest survives, and property tests:

- `durable.stream`: `StreamSpec` (create/append/close/delete/fork/producer)
  with 6 planted bugs; `SubSpec` (claim/ack/release/fencing/lease) with 4
  planted bugs; 6 property tests.
- `durable.execution`: `FenceSpec` (claim/heartbeat/settle/expire/reconcile/
  cancel) with 8 planted bugs; `ParkSpec` (park/wake/signal/cancel/take) with
  7 planted bugs; `EffectSpec` (replay/divergence/failure/record-once) with 4
  planted bugs; 6 property tests.
- `durable.workflow`: `WfSpec` (steps/sleep/wake/divergence/version/rollback/
  failed/signal/cancel) with 10 planted bugs; 3 property tests.
- `xstate`: `MachineModel` (statechart exploration over `Machine.step`) with
  conformance SUT over the real `Machine.step`, 3 planted bugs, input-driven
  initial snapshots, Mermaid rendering tests, and 176 differential conformance
  cases against XState v6.

Run them with `blood test durable.stream`, `blood test durable.execution`,
`blood test durable.workflow`, and `blood test xstate`.

## Benchmarks

`blood bench -k bench_` runs 29 benchmarks from the `benchmarks` workspace
package (Blood 0.0.21, `-O3`, Apple arm64). Highlights (median ns/iter):

| Package | Benchmark | ns/iter |
| --- | --- | ---: |
| durable.stream | `bench_offset_format_parse` | 74.49 |
| durable.stream | `bench_engine_append_read` | 1375.76 |
| durable.stream | `bench_engine_json_append` | 1871.05 |
| durable.execution | `bench_plan_park` | 0.25 |
| durable.execution | `bench_plan_retry` | 1.98 |
| durable.execution | `bench_backoff` | 1.96 |
| durable.execution | `bench_cron_next` | 38.64 |
| durable.execution | `bench_engine_start_settle` | 652.47 |
| durable.execution | `bench_runtime_execute` | 1979.00 |
| durable.execution | `bench_runtime_replay` | 2582.44 |
| durable.workflow | `bench_registry_lookup` | 44.04 |
| durable.workflow | `bench_workflow_run` | 2993.25 |
| durable.workflow | `bench_workflow_replay` | 3894.45 |
| xstate | `bench_xstate_initial_step` | 5174.52 |
| xstate | `bench_xstate_actor_run` | 3175.11 |

Full tables with p95 and peak RSS are in each package README.

### Rust comparison (`elm-effect-rs@4b22eca4`)

Five interleaved rounds of `blood bench -k bench_` and a Rust harness built
against the full `elm-effect-rs` checkout (`elm-effect`, `elm-effect-journal`,
`elm-effect-durable`, `elm-effect-elm`) on the same Apple arm64 machine.
Both sides are release builds with overflow checks (`blood bench -O3`; Rust
`opt-level = 3`, `lto = "thin"`, `codegen-units = 1`, `overflow-checks = true`).
Median ns/iter:

| Operation | Blood | Rust | Blood speedup |
| --- | ---: | ---: | ---: |
| Engine start + settle | 652.47 | 6468.32 | 9.9x |
| Engine park + wake | 574.17 | 5567.93 | 9.7x |
| Engine claim + heartbeat | 827.22 | 8103.50 | 9.8x |
| Cron next tick | 38.64 | 43.05 | 1.11x |
| Journal append | 127.23 | 595.53 | 4.7x |
| Journal read (100 rows) | 2112.19 | 11743.59 | 5.6x |
| Backoff delay | 1.96 | 2.00 | 1.02x |
| Plan retry | 1.98 | 2.00 | 1.01x |
| Plan park | 0.25 | 0.00 | timer floor (Rust folded) |
| Saga rollback plan | 99.49 | 175.15 | 1.76x |
| Runtime execute vs elm loop send | 1979.00 | 25357.25 | 12.8x |
| Runtime replay vs elm loop recover | 2582.44 | 2869.53 | 1.11x |
| Workflow run vs elm loop run | 2993.25 | 19575.53 | 6.5x |
| Workflow replay vs elm loop replay | 3894.45 | 21729.68 | 5.6x |

Blood wins or ties every comparable operation; the Rust `plan_park` harness
compiled the pure call away to 0.00 ns, while Blood's 0.25 ns is the benchmark
timer floor. Blood's `runtime_replay` does two worker passes (failed attempt
then replay) against one Rust `Loop::recover`.

## Examples

- [`examples/main.blood`](examples/main.blood): runs the stream engine demo,
  loopback HTTP client demo, execution runtime demo (steps, signal park/wake,
  cron, effects), workflow demo (registry, steps, signal, saga rollback,
  history), and xstate demo (JSON machine, pure step, actor system).
- [`examples/server/main.blood`](examples/server/main.blood): serves the
  Durable Streams HTTP protocol on `127.0.0.1:8080`, including live SSE via
  `DurableStreamsExchange` and `http.serve_exchange`.

```sh
blood run examples
blood build examples_server -o ./durable-server && ./durable-server
```

## Using the packages from another project

Workspace members (this repository):

```blood
Dep { name: "durable.stream", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.execution", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.workflow", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "xstate" }
```

From Git (pin the rename commit `rev`, or use `tag`/`branch`):

```blood
Dep {
    name: "durable.stream"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "durable/stream" }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
Dep {
    name: "durable.execution"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "durable/execution" }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
Dep {
    name: "durable.workflow"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "durable/workflow" }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
Dep {
    name: "xstate"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "xstate" }
}
```

The durable packages depend on `http` from Blood's own packages. A consuming package
needs grants for that transitive tree (verified with a fresh consumer package
against this repository):

```blood
Package {
    name: "consumer"
    version: "0.1.0"
    entry: "consumer.main"
    deps: [
        Dep { name: "durable.stream", source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "durable/stream" }, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "durable.execution", source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "durable/execution" }, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "durable.workflow", source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "durable/workflow" }, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "xstate", source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "xstate" } }
    ]
    grants: [
        Grant { via: ["durable.stream", "http"], caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Grant { via: ["durable.stream", "http", "schedule"], caps: [.Clock] }
        Grant { via: ["durable.stream", "http", "tls"], caps: [.Fs] }
        Grant { via: ["durable.stream", "http", "tls.io"], caps: [.Fs, .Net] }
    ]
}
```

Then run `blood pkg lock` and `blood check`. Benchmarks live in the separate
`benchmarks` package so library consumers do not compile `std.perf.Bencher`
code.

## Adopting in chiebukuro

The packages are pure Blood and keep chiebukuro-specific policy out, so they
can be added as Git dependencies (or vendored) without FFI or a Rust build:

- `durable.stream` can back append-only journals and event streams (daemon
  job events, memory elm pipeline journals, session capture streams) with a
  file-backed engine or the HTTP server/client for cross-process access.
- `durable.execution` maps onto the daemon worker and durable job handlers:
  `Engine` rows/leases/fences replace ad-hoc claim files, `cron.blood` can
  drive the 5 s cron tick, `Journal` snapshots plus `durable.stream` journal
  streams give crash recovery, and `RunCtx`/`run_effect` give idempotent
  journaled passes with replay divergence detection.
- `durable.workflow` gives workflow-shaped jobs (summarize/extract/reason/
  tree pipelines, multi-step memory jobs) a typed `run(ctx)` with durable
  sleeps, signals, persisted state, version/input pinning and LIFO saga
  compensation.
- `xstate` gives statechart-shaped flows (agent loops, UI state, approval
  pipelines) a pure Blood engine with JSON machines, deterministic actor
  scheduling, and virtual timers.
- All time is passed in as `now_ms`, so chiebukuro can drive the engines from
  its own clock and tests deterministically; `Engine.new_memory()` and
  `Journal.new_memory()` keep unit tests filesystem-free.

## Repository layout

```text
workspace.blood          workspace members + http grants
package.lock             pinned http/schedule/tls/tls.io dependencies
docs/                    documentation hub and guides
skills/                  repo-local agent skills
durable/stream/          protocol engine, server, client, tests, verify, bench, README
durable/execution/       state, cron, journal, engine, runtime, tests, verify, bench, README
durable/workflow/        types, ctx, engine, tests, verify, README
xstate/                  statechart engine, JSON machines, actor system, tests, verify, README
benchmarks/              all 29 benchmarks for the durable packages
examples/                runnable demos for all four packages
examples/server/         runnable Durable Streams HTTP server
```

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
