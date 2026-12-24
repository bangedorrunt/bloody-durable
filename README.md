# bloody-durable

Reusable durable-execution packages in pure Blood (0.0.21), built on Blood's
standard library and the first-party `http` package. No Rust, C, or FFI.

| Package | What it is | Tests | Verify models | Benchmarks |
| --- | --- | ---: | --- | ---: |
| [`durable_stream`](durable_stream/README.md) | Durable Streams protocol engine, HTTP server layer and typed client | 35 | 2 (`StreamSpec`, `SubSpec`), 10 planted bugs | 7 |
| [`durable_execution`](durable_execution/README.md) | Runs, leases, generation fences, retries, parks, signals, cron, journal and runtime | 62 | 3 (`FenceSpec`, `ParkSpec`, `EffectSpec`), 19 planted bugs | 10 |
| [`durable_workflow`](durable_workflow/README.md) | Rivet-workflows-shaped API: definitions, registry, actions, `run(ctx)`, replay, saga rollback, history | 19 | 1 (`WfSpec`), 10 planted bugs | 6 |

All 116 tests pass, all 6 `pkg/verify` models pass exhaustive safety and
conformance over the real code, and all 39 planted bugs are caught by
`verify.breaks`.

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

`blood run examples` runs the three package demos plus a loopback HTTP
client/server round trip. `durable-server` serves the Durable Streams HTTP
protocol on `127.0.0.1:8080` (in-memory engine).

## Packages

### durable_stream

The Durable Streams protocol: create (idempotent, config-checked, fork),
append (idempotent producers, epoch fencing, sequence gaps, `Stream-Seq`),
close, soft delete with cascade GC, head, catch-up/long-poll/SSE reads, JSON
mode flattening, TTL expiry, opaque sortable offsets and cursors, plus the
`__ds` subscription control plane (glob stream sets, claim/ack/release with
generation fencing and lease expiry, HMAC-signed webhooks with retry and
auto-ack, JWKS). Ships an in-memory and file-backed engine, an `http.App`
server layer (`DurableStreamsApp`), and a typed `Client` over `http.Call`.

See [durable_stream/README.md](durable_stream/README.md).

### durable_execution

Durable execution primitives: an 18-edge run/effect state machine, leases and
generation fences, fixed/linear/exponential backoff and retry planning, parks
and latched signals, 5-field cron parsing and tick planning, a journal with
atomic snapshots and per-run `durable_stream` journal streams, crash recovery
from snapshot or stream log, idempotent journaled effects with replay
divergence detection, a `RunCtx` runtime (`step`, `step_retry`, `park`,
`signal`, `await_signal`, `set_state`), `execute_run` / `tick` / `recover`,
LIFO saga rollback planning, joins, guarded starts and continue-as-new.

See [durable_execution/README.md](durable_execution/README.md).

### durable_workflow

A Rivet-workflows-shaped layer over `durable_execution`: `WorkflowDef` with
version/attempts/retry, a `Registry` of workflows and external actions,
`WfCtx` (`step`, `try_step`, `step_retry`, `action`, `sleep`, `wait_for`,
`signal`, `state`, `set_state`, `rollback_checkpoint`, `compensate`), replay
from journaled effects, version and input pinning, persisted state, LIFO saga
compensation on terminal failure, `query_workflow`, `workflow_history`,
`cancel_workflow`, `signal_workflow`, `invoke_action` and `join_workflows`.

See [durable_workflow/README.md](durable_workflow/README.md).

## Verification

Each package has `pkg/verify` models with conformance SUTs over the real
implementation, broken SUTs, planted-bug mutation gates (`verify.breaks`),
honest survives, and property tests:

- `durable_stream`: `StreamSpec` (create/append/close/delete/fork/producer)
  with 6 planted bugs; `SubSpec` (claim/ack/release/fencing/lease) with 4
  planted bugs; 6 property tests.
- `durable_execution`: `FenceSpec` (claim/heartbeat/settle/expire/reconcile/
  cancel) with 8 planted bugs; `ParkSpec` (park/wake/signal/cancel/take) with
  7 planted bugs; `EffectSpec` (replay/divergence/failure/record-once) with 4
  planted bugs; 6 property tests.
- `durable_workflow`: `WfSpec` (steps/sleep/wake/divergence/version/rollback/
  failed/signal/cancel) with 10 planted bugs; 3 property tests.

Run them with `blood test durable_stream`, `blood test durable_execution`, and
`blood test durable_workflow`.

## Benchmarks

`blood bench -k bench_` runs 23 benchmarks from the `benchmarks` workspace
package (Blood 0.0.21, `-O3`, Apple arm64). Highlights (median ns/iter):

| Package | Benchmark | ns/iter |
| --- | --- | ---: |
| durable_stream | `bench_offset_format_parse` | 74.95 |
| durable_stream | `bench_engine_append_read` | 1543.7 |
| durable_stream | `bench_engine_json_append` | 2127.3 |
| durable_execution | `bench_plan_park` | 3.91 |
| durable_execution | `bench_cron_next` | 39.63 |
| durable_execution | `bench_engine_start_settle` | 774.4 |
| durable_execution | `bench_runtime_execute` | 2290.8 |
| durable_execution | `bench_runtime_replay` | 2928.9 |
| durable_workflow | `bench_registry_lookup` | 43.35 |
| durable_workflow | `bench_workflow_run` | 3430.8 |
| durable_workflow | `bench_workflow_replay` | 4442.9 |

Full tables with p95 and peak RSS are in each package README.

## Examples

- [`examples/main.blood`](examples/main.blood): runs the stream engine demo,
  loopback HTTP client demo, execution runtime demo (steps, signal park/wake,
  cron, effects) and workflow demo (registry, steps, signal, saga rollback,
  history).
- [`examples/server/main.blood`](examples/server/main.blood): serves the
  Durable Streams HTTP protocol on `127.0.0.1:8080`.

```sh
blood run examples
blood build examples_server -o ./durable-server && ./durable-server
```

## Using the packages from another project

Workspace members (this repository):

```blood
Dep { name: "durable_stream", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable_execution", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable_workflow", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
```

From Git (pin `rev` to a commit SHA, or use `branch`/`tag`):

```blood
Dep {
    name: "durable_stream"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", branch: "main", path: "durable_stream" }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
Dep {
    name: "durable_execution"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", branch: "main", path: "durable_execution" }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
Dep {
    name: "durable_workflow"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", branch: "main", path: "durable_workflow" }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
```

The packages depend on `http` from Blood's own packages. A consuming package
needs grants for that transitive tree (verified with a fresh consumer package
against this repository):

```blood
Package {
    name: "consumer"
    version: "0.1.0"
    entry: "consumer.main"
    deps: [
        Dep { name: "durable_stream", source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", branch: "main", path: "durable_stream" }, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "durable_execution", source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", branch: "main", path: "durable_execution" }, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "durable_workflow", source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", branch: "main", path: "durable_workflow" }, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
    ]
    grants: [
        Grant { via: ["durable_stream", "http"], caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Grant { via: ["durable_stream", "http", "schedule"], caps: [.Clock] }
        Grant { via: ["durable_stream", "http", "tls"], caps: [.Fs] }
        Grant { via: ["durable_stream", "http", "tls.io"], caps: [.Fs, .Net] }
    ]
}
```

Then run `blood pkg lock` and `blood check`. Benchmarks live in the separate
`benchmarks` package so library consumers do not compile `std.perf.Bencher`
code.

## Adopting in chiebukuro

The packages are pure Blood and keep chiebukuro-specific policy out, so they
can be added as Git dependencies (or vendored) without FFI or a Rust build:

- `durable_stream` can back append-only journals and event streams (daemon
  job events, memory elm pipeline journals, session capture streams) with a
  file-backed engine or the HTTP server/client for cross-process access.
- `durable_execution` maps onto the daemon worker and durable job handlers:
  `Engine` rows/leases/fences replace ad-hoc claim files, `cron.blood` can
  drive the 5 s cron tick, `Journal` snapshots plus `durable_stream` journal
  streams give crash recovery, and `RunCtx`/`run_effect` give idempotent
  journaled passes with replay divergence detection.
- `durable_workflow` gives workflow-shaped jobs (summarize/extract/reason/
  tree pipelines, multi-step memory jobs) a typed `run(ctx)` with durable
  sleeps, signals, persisted state, version/input pinning and LIFO saga
  compensation.
- All time is passed in as `now_ms`, so chiebukuro can drive the engines from
  its own clock and tests deterministically; `Engine.new_memory()` and
  `Journal.new_memory()` keep unit tests filesystem-free.

## Repository layout

```text
workspace.blood          workspace members + http grants
package.lock             pinned http/schedule/tls/tls.io dependencies
durable_stream/          protocol engine, server, client, tests, verify, bench, README
durable_execution/       state, cron, journal, engine, runtime, tests, verify, bench, README
durable_workflow/        types, ctx, engine, tests, verify, README
benchmarks/              all 23 benchmarks for the three packages
examples/                runnable demos for all three packages
examples/server/         runnable Durable Streams HTTP server
```

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
