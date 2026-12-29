# bloody-durable

Pure Blood packages for durable actors and workflows.

`durable.actors` is the main model and follows Rivet Actors and Workflows:
keyed actors, parallel actions, lifecycle hooks, connections and events,
schedules, cron jobs, per-actor SQLite, and actor workflows in one runtime.
Golem ideas add complements such as snapshots, fork, retries, promises,
read-only caches, and sagas. Streams, HTTP hosting, LLM helpers, and deployment
tools support the runtime.

The workspace pins Blood 0.0.25 and locks `http`, `schedule`, `tls`,
`tls.io`, `html`, `verify`, `yaml`, `sql`, `sql.sqlite`, and `bsqlite` at
Blood commit `427981f4d5a5` (tag `v0.0.25`). There is no Rust, C, FFI, or
embedded JavaScript runtime.

## Start here

| Goal | Start with |
| --- | --- |
| Stateful service, actor, or approval flow that survives restarts | [`durable.actors`](durable/actors/README.md) and the [golden-path example](examples/golden_path/README.md) |
| Workflow with steps, sleeps, signals, SQL, retries, and history | Actor mode in [`durable.actors`](docs/guides/durable-workflows.md) and the [Rivet live example](examples/rivet_live/main.blood) |
| Existing `WfCtx` workflows over `durable.execution` | [`durable.workflow`](durable/workflow/README.md) |
| Append-only log, SSE feed, WebSocket stream, or typed stream client | [`durable.stream`](durable/stream/README.md) |
| Durable agent session with tools, steering, child sessions, and streamed events | [`durable.host`](durable/host/README.md) and the [host services guide](docs/guides/host-services.md#agent-sessions)
| Actor HTTP API, webhooks, journaled agent turns, or LLM helpers | [`durable.host`](durable/host/README.md) |
| Per-actor SQLite and journaled SQL steps | [`durable.sql`](durable/sql/README.md) |
| `golem.yaml` config, deploy plan, or config-driven server | [`durable.deploy`](durable/deploy/README.md) |
| Runs, leases, retries, parks, signals, cron, and journals | [`durable.execution`](durable/execution/README.md) |
| Statecharts and deterministic actors | [`xstate`](xstate/README.md) |

## Mental model

- **Actor:** one durable record per key. An action is one call. State, vars,
schedules, promises, and SQLite belong to that actor.
- **Workflow:** actor mode. Set `workflow: true` and give the actor a `run`
function. The workflow shares the actor key, state, actions, SQLite, events,
and schedules.
- **Host:** an HTTP seam around `ActorSystem`. `HostExchange` calls your
`HostHandler`, runs `tick`, serves actor workflow, queue, and session routes,
and projects actor events into streams. Wire a `HostWorkflowHandler` layer for
workflow code and a `ToolExecutor` layer for session tools.
- **Agent session:** an actor (`AgentSession`) that stores the turn history,
replays request ids, runs the model and tool loop, and broadcasts delta and
message events to actor streams. Child sessions are separate actors linked
from the parent snapshot.
- **Stream:** the append-only log and transport layer. Use it for replay,
SSE, WebSocket, and large logs. Actor events project into
`actors/{type}/{id}/...` streams.
- **Execution engine:** the low-level run, lease, park, and journal layer.
Use it for custom workers or legacy `durable.workflow`; new workflows use
actor workflow mode.

## Documentation

- [Documentation hub](docs/README.md) — all guides and references.
- [Changelog](CHANGELOG.md) — release history.
- [Getting started](docs/guides/getting-started.md) — install, run the
  workspace, and choose a package.
- [Golden-path example](examples/golden_path/README.md) — one actor with
  typed JSON state, a durable step, restart recovery, and an approval wait.
- [Durable actors](docs/guides/durable-actors.md),
  [durable workflows](docs/guides/durable-workflows.md),
  [durable streams](docs/guides/durable-streams.md),
  [host services](docs/guides/host-services.md),
  [durable execution](docs/guides/durable-execution.md), and
  [XState](docs/guides/xstate.md) — package guides.
- [Recipes](docs/guides/recipes.md) — approvals, workflows, cron, SSE,
  webhooks, recovery, and statecharts.
- [Testing and verification](docs/guides/testing-and-verification.md) — test
  layout, `pkg/verify` models, mutation gates, and checks.
- [Skills](skills/README.md) — repo-local agent skills.
- [Compatibility](#compatibility) — Rivet and Golem mappings, upstream
  parity, and `parity` contract.

## Quick start

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood lint
blood bench -k bench_
blood run examples
blood run examples_rivet_live.main
blood build examples_golden_path.main -o ./golden-path
./golden-path
blood build examples_server.main -o ./durable-server
blood build examples_host.main -o ./durable-host
blood build examples_golem.main -o ./golem
```

`./golden-path` runs one actor through a durable step, two file-backed
restarts, and an approval promise. It writes under `.golden_path/` and resets
that directory on each run. `blood run examples` runs the five package demos
plus a loopback HTTP client/server round trip. `durable-server` serves the
Durable Streams HTTP protocol on `127.0.0.1:8080` (in-memory engine) with live
SSE via `DurableStreamsShared.New`, `DurableStreamsWorker`, a
`http.WorkerPool`, `DurableStreamsExchange`, and `http.serve_exchange`; try
`curl -N 'http://127.0.0.1:8080/demo?offset=now&live=sse'`. `durable-host`
serves actor routes, webhooks, agent sessions, journaled turns, and streams on
`127.0.0.1:8081`; try
`curl -X POST http://127.0.0.1:8081/actors/Counter/demo/call/add -d 3`.
`golem` reads `examples/golem/golem.yaml` (or a path you pass) and serves
configured actors, agents, streams, and the WebSocket bridge on port 8082:
`./golem plan examples/golem/golem.yaml`, then
`./golem serve examples/golem/golem.yaml`. The `golem.yaml` subset, deploy
manifest, and CLI are documented in [`durable/deploy`](durable/deploy/README.md).

## Packages

### durable.actors

Rivet Actors and Workflows in one runtime on plain Blood handlers.
`ActorRuntime` adds keys, parallel actions, lifecycle hooks, connections,
events, one-shot schedules, five-field UTC cron, per-actor SQLite effects,
and actor workflows with steps, per-step retries/backoff/timeouts, sleeps,
signals, durable queues, join/race/scoped loops, rollback callbacks, SQL
effects, progress events, inspection, and history. Golem complements add
idempotency keys, read-only caches with TTL,
promises and webhook URLs, snapshots, update by snapshot or replay, revert,
fork with `phantom_id` routing, sqlite file copy, and retry policies. The
legacy `ActorSystem` core keeps single-call FIFO queues and direct oplog
replay. File storage writes `meta.json`, `events.json`, and one record file
per actor at `records/<type>/<id>.json`, so a save writes only changed
actors. Legacy `<root>/actors.json` snapshots still load. Fork copies SQLite
once on first use; `actor_transaction` and `ctx.db_transaction` wrap SQL in a
transaction. `ActorRuntime.tick` drives timers, schedules, cron jobs, and
due workflows.

See [durable/actors/README.md](durable/actors/README.md) and the
[durable actors guide](docs/guides/durable-actors.md).

### durable.workflow

The legacy multi-step workflow layer over `durable.execution`. It keeps
`WorkflowDef`, `Registry`, `WfCtx` (`step`, `try_step`, `step_retry`,
`action`, `sleep`, `wait_for`, `signal`, `state`, `set_state`,
`rollback_checkpoint`, `compensate`), replay from journaled effects, version
and input pinning, persisted state, LIFO saga compensation, history, signals,
actions, and joins for existing code. New workflows should use actor mode
`run` in `durable.actors`, which shares actor keys, SQLite, actions, state,
events, and schedules.

See [durable/workflow/README.md](durable/workflow/README.md) and the
[durable workflows guide](docs/guides/durable-workflows.md).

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
server layer (`DurableStreamsApp`), shared state (`DurableStreamsShared`), a
streaming `http.Exchange` layer (`DurableStreamsExchange`) with worker pool
offload (`DurableStreamsWorker`) for live SSE, the WebSocket bridge
(`ws_serve`, `ws_stream_url`) that maps `/ws/{stream-path}` frames onto stream
append/read, and a typed `Client` over `http.Call`.

See [durable/stream/README.md](durable/stream/README.md) and the
[durable streams guide](docs/guides/durable-streams.md).

### durable.stream reader/writer

`DurableReader` and `DurableWriter` add stream I/O helpers on top of the
engine: JSON batching, 1 MiB record and 4096 message limits, producer epoch
bumps, sequence-gap repair and bounded retries.

### durable.host

An in-process HTTP host on `http.Exchange`: `ActorHost.New` holds actor state,
sessions, and agent journals and needs a `HostWorkflowHandler` layer; `HostExchange` serves `POST /actors/{type}/{id}/call/{method}`,
`GET /actors/{type}/{id}` and `/history` and `/promises`,
`POST /actors/{type}/{id}/fork`, `DELETE /actors/{type}/{id}`, workflow
routes (`/workflow`, `/workflow/resume`, `/workflow/inspect`,
`/workflow/signals/{signal_id}`, `/workflow/cancel`, and
`/queues/{queue}`), `GET/POST /webhooks/{name}/{promise_id}`, and the legacy
agent run routes. `HostWorkflowHandler` supplies workflow code.
`ActorHost.tick`, `pending_events`, and `mark_events_projected` own
host-driven time, workflow ticks, and event projection. Sessions use
`POST /agents/{agent_id}/sessions/{session_id}/prompt` (`Idempotency-Key`
replays the turn), `/steer`, `/abort`, `/children`, and
`GET /agents/{agent_id}/sessions/{session_id}`. A `ToolExecutor` layer
supplies tools; failed tool calls and model errors return events. Session
state is bounded to 256 messages, 64 queued steers, and 64 child links, and
abort stops a running prompt before its next model or tool round. Session
deltas and messages project to `actors/{type}/{id}/events` and
`actors/AgentSession/<agent>:<session>/session.delta` or `session.message`.
Actor-scoped streams require auth and an existing actor when configured. A
single optional bearer token guards actor, session, and agent routes. Stream
routes keep the worker body plan and share the exchange with
`DurableStreamsShared`. LLM helpers add `llm_chat` with retries,
`llm_structured<T>` JSON-schema output, `llm_tool_loop`, and
`llm_journaled_tool_loop` over the same Engine journal.

See [durable/host/README.md](durable/host/README.md) and the
[host services guide](docs/guides/host-services.md).

### durable.sql

Per-actor SQLite storage on Blood's `sql`, `sql.sqlite`, and `bsqlite`
packages. `actor_db_path` maps `(type, id)` to
`<root>/actors/<type>/<id>.sqlite`; `exec`, `exec_script`, `migrate`,
`query`, `query_as<T>`, `scalar_i64`, `scalar_text`, and `check` open that
database. `step_exec` and `step_query` journal SQL through
`ActorCtx.replay_step` / `record_step`, so replay returns recorded change
counts or rows. There is no ORM, connection pool, or Postgres/MySQL/Ignite
layer.

See [durable/sql/README.md](durable/sql/README.md).

### durable.deploy

Config-driven deployment helpers: `parse_app_config` / `load_app_config` read a
`golem.yaml` subset through Blood's `yaml` package; `build_plan` validates
unique actor types and agent names and renders ordered steps; `apply_deploy`
writes `<config_dir>/.golem/deploy.json`; `run_cli` handles
`plan`, `deploy [--dry-run]`, `serve`, and `help`; `serve_app` runs a
config-driven host with the generic actor handler, configured agents, shared
streams, and the WebSocket bridge. [`examples/golem`](examples/golem/README.md)
is the runnable binary.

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

## Scope and differences

`bloody-durable` is a library for Blood programs, not a hosted platform.

- **Actors recover from recorded work.** `ActorSystem` saves one state string,
  snapshots, an oplog of host calls and durable steps, promises, and
  schedules. Replay returns recorded results. It does not restore full
  process memory.
- **State is a string.** Use `std.json.encode` and `std.json.decode` with
  your own struct, or per-actor SQLite through `ActorCtx.db_*`. There is no
  typed state column in the actor record.
- **Workflows are an actor mode.** Set `ActorDef.workflow = true` and
  `ActorBehavior.run`. Each workflow shares its actor key, actions, state,
  vars, SQLite file, events, and schedules. The older `durable.workflow`
  package remains for legacy `WfCtx` code on `durable.execution`.
- **No isolation or permission system.** Actors run as Blood functions in the
  same process. There is no WASM sandbox and no per-actor permission model
  like Golem.
- **No hosted cluster.** There is no control plane, network actor mesh, or
  multi-region storage. Storage is memory, one JSON snapshot, or SQLite files
  on local disk.

## Compatibility

The API shapes and guides follow four upstream docs sets: [Rivet](https://rivet.dev/docs/)
and [its guides](https://rivet.dev/guides/), [Blood for Golem](https://golemcloud.github.io/blood-golem/),
the [Durable Streams protocol](https://github.com/durable-streams/durable-streams/blob/main/PROTOCOL.md),
and [XState](https://stately.ai/docs/xstate). The implementation adapts them
to Blood: engines are deterministic and host-driven, time is passed in as
`now_ms`, storage is in memory or local files, and there is no hosted control
plane, JavaScript runtime, or network actor mesh.

- [Rivet mapping](docs/guides/rivet-mapping.md) — Rivet actor docs and guide
  topics translated to these Blood APIs.
- [Golem mapping](docs/guides/golem-mapping.md) — Golem 1.6 / Blood for Golem
  docs mapped to actors, stream reader/writer, workflows, and host seams.
- [Upstream docs parity](docs/guides/upstream-parity.md) — all 33 tracked
  surfaces, status values, upstream guide links, and known gaps.
- [`parity`](parity/README.md) — versioned sync contract for Golem, Rivet
  Actors, Durable Streams, and XState. The contract lives in
  [`parity/contract.json`](parity/contract.json).
- [Durable streams guide](docs/guides/durable-streams.md) and
  [XState guide](docs/guides/xstate.md) — protocol and statechart references.

## Verification

All 540 workspace tests pass. Each package has `pkg/verify` models with conformance
SUTs over the real implementation, broken SUTs, planted-bug mutation gates (`verify.breaks`),
honest survives, and property tests:

- `durable.stream`: `StreamSpec` (create/append/close/delete/fork/producer)
  with 6 planted bugs; `SubSpec` (claim/ack/release/fencing/lease) with 4
  planted bugs; 7 property tests.
- `durable.execution`: `FenceSpec` (claim/heartbeat/settle/expire/reconcile/
  cancel) with 8 planted bugs; `ParkSpec` (park/wake/signal/cancel/take) with
  7 planted bugs; `EffectSpec` (replay/divergence/failure/record-once) with 4
  planted bugs; 6 property tests.
- `durable.workflow`: `WfSpec` (steps/sleep/wake/divergence/version/rollback/
  failed/signal/cancel) with 10 planted bugs; 3 property tests.
- `durable.actors`: `ActorSpec` (idle/waiting/blocked, queue, cache, blocked
  refusal) with 6 planted bugs, broken-SUT checks, and 6 property tests.
- `xstate`: `MachineModel` (statechart exploration over `Machine.step`) with
  conformance SUT over the real `Machine.step`, 3 planted bugs, input-driven
  initial snapshots, Mermaid rendering tests, an independent breaker
  reference property test, and 176 differential conformance cases against
  XState v6.

Run them with `blood test durable.stream`, `blood test durable.execution`,
`blood test durable.workflow`, `blood test durable.actors`,
`blood test durable.sql`, `blood test durable.deploy`, and
`blood test xstate`. External Stately model checks and live HTTP checks live
under [`verification/`](verification/README.md).

Live comparison on 2026-12-28 ran the official
`@durable-streams/server-conformance-tests@0.3.7` suite against this server
and the upstream `@durable-streams/server@0.3.9` reference server: both
passed 332 tests with 6 skipped (exit 0). A live `xstate@6.0.0-beta.15`
differential run over the 176 conformance cases passed all 176. See
[`verification/README.md`](verification/README.md#live-comparison).

## Benchmarks

`blood bench -k bench_` runs 32 benchmarks from the `benchmarks` workspace
package (Blood 0.0.25, `-O3`, Apple arm64). Highlights (median ns/iter):

| Package | Benchmark | ns/iter |
| --- | --- | ---: |
| durable.actors | `bench_actor_memory_action` | 1262048 |
| durable.actors | `bench_actor_file_autosave` | 432029 |
| durable.actors | `bench_actor_workflow_step` | 842521 |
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
  history), actor demo (calls, idempotency, read-only cache, fork), and xstate
  demo (JSON machine, pure step, actor system).
- The parity contract has tests in [`parity/contract_tests.blood`](parity/contract_tests.blood).
- [`examples/server/main.blood`](examples/server/main.blood): serves the
  Durable Streams HTTP protocol on `127.0.0.1:8080`, including live SSE via
  `DurableStreamsShared.New`, `DurableStreamsWorker`, a `http.WorkerPool`,
  `DurableStreamsExchange`, and `http.serve_exchange`.
- [`examples/host/main.blood`](examples/host/main.blood): serves actor routes,
  webhooks, journaled agent turns, and streams on `127.0.0.1:8081`.
- [`examples/golem/main.blood`](examples/golem/main.blood): config-driven
  server with `golem.yaml`, deploy commands, and the WebSocket bridge on
  `127.0.0.1:8082`.
- [`examples/golden_path/main.blood`](examples/golden_path/main.blood): one
  actor with typed JSON state, a durable step, two restarts, and an approval
  promise.
- [`examples/rivet_live/main.blood`](examples/rivet_live/main.blood): live
  runnable check of keys, cron, connections, actor workflow SQL, sleep,
  signal, events, and two restarts.

```sh
blood run examples
blood run examples_rivet_live.main
blood build examples_server.main -o ./durable-server && ./durable-server
```

## Using the packages from another project

Workspace members (this repository):

```blood
Dep { name: "durable.stream", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.execution", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.workflow", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.actors", caps: [.Clock, .Fs, .Stdio] }
Dep { name: "durable.host", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.sql", caps: [.Clock, .Fs, .Stdio] }
Dep { name: "durable.deploy", caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio] }
Dep { name: "parity" }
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
package.lock             pinned v0.0.25 http/schedule/tls/tls.io/html/verify packages
docs/                    documentation hub and guides
skills/                  repo-local agent skills
durable/stream/          protocol engine, server, client, tests, verify, bench, README
durable/execution/       state, cron, journal, engine, runtime, tests, verify, bench, README
durable/workflow/        types, ctx, engine, tests, verify, README
durable/actors/         unified actor and workflow runtime, SQLite, cron, retry, schema, tests, README
durable/host/           actor host, HTTP exchange, sessions/tools, agent runtime, LLM helpers, tests, README
durable/sql/            per-actor SQLite and journaled SQL steps, tests, README
durable/deploy/         golem.yaml config, deploy plan/manifest, CLI, config server, tests, README
parity/                 versioned upstream sync contract and tests
xstate/                  statechart engine, JSON machines, actor system, tests, verify, README
benchmarks/              all 32 benchmarks for the durable packages
examples/                runnable demos for the five engine packages
examples/golden_path/    golden-path actor with state, step, restart recovery, and approval wait
examples/rivet_live/     live actor + workflow test binary with restart checks
examples/server/         runnable Durable Streams HTTP server
examples/host/           runnable durable host server (actors, webhooks, agents, streams)
examples/golem/          runnable config server with golem.yaml and deploy CLI
verification/            Stately models, XState trace conform, live HTTP and host scripts
```

## License

MIT. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
