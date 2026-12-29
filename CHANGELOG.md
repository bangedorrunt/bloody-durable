# Changelog

Notable changes to this project. Versions match `local_version` in
[`parity/contract.json`](parity/contract.json).

## 0.6.0 - 2026-12-29

### Added

- Workflow step retries, backoff, and timeouts through `step_with` and
  `try_step_with`.
- Durable workflow queues: `ActorCtx.queue_send`, `ActorRuntime.queue_send`,
  `queue_next`, `queue_next_batch`, `queue_next_any`, queue waits with
  timeout, and wake on send.
- Workflow control flow: `join`, `race`, and `scoped_loop` with nested branch
  and loop scopes.
- Rollback and compensation through `step_rollback`, `rollback_checkpoint`,
  explicit `rollback`, and automatic compensation on terminal failure.
- Workflow progress events and `workflow_inspect`.
- Host workflow and queue routes for start, resume, inspect, signal, cancel,
  queue send, and history, plus the `HostWorkflowHandler` service.

### Changed

- Workflow effects key by scope, name, and occurrence, so repeated names in
  loops and branches stay distinct.
- Workflow waits record waiting effects and reject changed replay inputs such
  as a new signal name or timeout.
- `cancel_workflow` rejects a workflow that is already cancelled.
- Workflow SQL saves a pending effect before it runs. A crash can repeat the
  statement.
- Signal waits with an optional timeout always record a waiting effect.

### Fixed

- Queue sequence ids stay monotonic across context and runtime sends.
- Workflow progress events stay out of connection event queues.

## 0.5.0 - 2026-12-29

### Added

- Unified Rivet actor runtime with keys, parallel actions, lifecycle hooks,
  connections and events, schedules, cron, per-actor SQLite, and workflows as
  an actor mode.
- Durable `AgentSession` actors with request replay, steering, abort, child
  sessions, SQLite turn mirror, and tool loops.
- Host actor routes, webhook completion, tick, fork, delete, session routes,
  bearer auth, event projection to actor streams, and journaled agent turns.
- Dirty record bundles with lazy SQLite fork copies and transactions.

### Changed

- Bound actor schedules, workflow signals, connections, session state, SQLite
  mirror rows, and abort slots.
- Host locks stay free during model and tool calls. `/abort` cancels in-flight
  model calls on multi-width schedulers.
- A second concurrent session prompt returns `409 session_busy`.
- Actor events drain in batches on each host route.

### Fixed

- Missing SQLite mirror rows repair on replay.
- Disconnected connections and destroyed actors drop stale event queues.

## 0.4.0 - 2026-12-28

### Added

- Per-actor SQLite helpers and journaled SQL steps.
- Config-driven `golem.yaml` deploy plan, manifest, CLI, and server.
- WebSocket stream bridge, LLM helpers, and golden-path example.
- Explicit phase types in actors, streams, and runtime parks, with snapshot
  normalization for old data.

## 0.3.0 - 2026-12-28

### Added

- `durable.host` with actor HTTP routes, webhook completion, bearer auth,
  journaled agent turns, and shared stream routes.
- Actor step save points, fork phantom routing, stream HTTP reader and writer,
  and actor-scoped stream paths.

### Changed

- Pin the toolchain to Blood 0.0.25.

## 0.2.0 - 2026-12-28

### Added

- `durable.actors` package.
- Upstream parity contract and guides for Golem, Rivet Actors, Durable
  Streams, and XState.

### Fixed

- Stream protocol gaps found by the official conformance suite.
- XState conformance cases from the live differential run.

## 0.1.0 - 2026-12-25

### Added

- Durable Streams, durable execution, and durable workflow packages.
- Examples, benchmarks, and verify models.
