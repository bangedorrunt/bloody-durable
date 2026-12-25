# Rivet concepts mapped to bloody-durable

The guides and APIs here are informed by [Rivet's documentation](https://rivet.dev/docs/),
especially [actors and workflows](https://rivet.dev/docs/actors/workflows/)
and the [guides](https://rivet.dev/guides/). This page translates the Rivet
concepts and guide topics into the Blood packages in this repository.

The short version: `bloody-durable` keeps the durable-workflow shape and
protocol ideas, but it is a library, not a hosted platform. There is no
control plane, no JavaScript runtime, no SQLite actor database, and no
built-in network actor mesh. Engines are deterministic, time is passed in as
`now_ms`, and storage is in-memory or file-backed.

## Concept map

| Rivet concept or guide topic | In bloody-durable | Where to start |
| --- | --- | --- |
| Actors as stateful, addressable units | `xstate.ActorSystem` for in-process deterministic actors; `durable.stream` for event streams; `durable.execution` for leased runs | [XState guide](xstate.md), [Durable streams guide](durable-streams.md) |
| Workflows with durable steps | `durable.workflow` (`WorkflowDef`, `WfCtx.step`, `run_workflow`) on top of `durable.execution` | [Durable workflows guide](durable-workflows.md) |
| Durable steps and replay | `WfCtx.step` / `RunCtx.step` journaled effects; `run_effect`; replay divergence detection | [Durable workflows guide](durable-workflows.md), [Durable execution guide](durable-execution.md) |
| Sleeps and durable timers | `WfCtx.sleep`, `RunCtx.park`, `Engine.park_until`, `tick`, `recover`; `xstate` virtual timers for statecharts | [Durable execution guide](durable-execution.md), [XState guide](xstate.md) |
| Signals and human-in-the-loop approvals | `signal_workflow` + `WfCtx.wait_for`; `Engine.signal` + `RunCtx.await_signal` | [Recipes: approval](recipes.md#human-in-the-loop-approval) |
| Cron jobs and scheduled runs | `parse_cron`, `next_after_ms`, `plan_cron_tick`, `fire_key`; drive runs with `execute_run`/`tick` | [Recipes: cron](recipes.md#scheduled-cron-jobs) |
| Realtime streams and SSE | `durable.stream` live SSE (`DurableStreamsExchange`, `http.serve_exchange`, `Client.sse`) | [Durable streams guide](durable-streams.md), [Recipes: SSE](recipes.md#realtime-stream-over-http-and-sse) |
| Webhooks and event fan-out | `durable.stream` `__ds` subscriptions: `pull-wake` and Ed25519-signed `webhook` delivery | [Durable streams guide](durable-streams.md), [Recipes: webhooks](recipes.md#reliable-webhook-fan-out) |
| Queues and append-only logs | `durable.stream` streams, offsets, producers, forks, TTL, subscriptions | [Durable streams guide](durable-streams.md) |
| State machines and statecharts | `xstate` JSON machines, guards, actions, parallel/history/choice states, actors | [XState guide](xstate.md) |
| Crash recovery | File-backed `durable.execution.Engine` journal snapshots + per-run `durable.stream` journal streams; `recover` | [Recipes: crash recovery](recipes.md#crash-recovery-and-replay) |
| Retries and backoff | `BackoffPolicy` (`Fixed`, `Exponential`), `plan_retry`, `step_retry`, workflow retry policy | [Durable execution guide](durable-execution.md) |
| Leases and fencing | `Engine.claim`, `heartbeat`, `settle`, `expire_lease`, `reconcile`, generation fences | [Durable execution guide](durable-execution.md) |
| Saga compensation | `rollback_checkpoint`, `run_workflow_saga`, `plan_saga_rollback` | [Durable workflows guide](durable-workflows.md) |
| Observability and history | `Engine.events_for`, `Engine.effects_for`, `workflow_history`, `ActorSystem` records | [Durable execution guide](durable-execution.md), [XState guide](xstate.md) |
| Deployment and hosting | Build a Blood binary; choose in-memory or file-backed storage; embed the HTTP server; terminate TLS in front | [Getting started](getting-started.md), [Durable streams guide](durable-streams.md) |

## Rivet guide topics adapted

### Quickstart and local development

Rivet's docs start with a project and a local runtime. Here, the equivalent is
a Blood workspace with the packages as dependencies:

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood run examples
```

See [Getting started](getting-started.md) for dependency snippets and the
`Package` grants needed for the transitive `http` tree.

### Workflows

Rivet's [workflows guide](https://rivet.dev/docs/actors/workflows/) describes
workflows as durable, replayable functions with steps, sleeps, and signals.
`durable.workflow` mirrors that shape:

- Define a workflow with `workflow_def` and optional version/attempt/retry
  overrides.
- Write a handler `fn(mut WfCtx) -> Result<str, str>`.
- Use `ctx.step` for journaled effects, `ctx.sleep` for durable waits,
  `ctx.wait_for` for signals, and `ctx.rollback_checkpoint` for saga
  compensation.
- Drive the workflow with `run_workflow`, `run_registered`, or
  `run_workflow_saga`.

The main difference is that `run_workflow` is a single worker pass. Your
scheduler decides when to call it again for sleeping runs or due wakes. See
[Durable workflows guide](durable-workflows.md).

### Durable steps and replay

Rivet's durable execution model records step results and replays them on
recovery. Here, every `WfCtx.step` / `RunCtx.step` is a journaled effect keyed
by `(run_key, step)`. A replay returns the recorded output without calling the
effect again, replays recorded failures as failures, and fails on changed
input. The lower-level `run_effect` exposes the same behavior directly.

### Realtime and streams

Rivet's realtime guides cover streaming updates to clients. Here,
`durable.stream` provides:

- Catch-up, long-poll, and SSE reads.
- Live SSE via `DurableStreamsExchange` and `http.serve_exchange`.
- A typed `Client` over `http.Call`.
- Forked streams, JSON mode, producers, and TTL.

There is no WebSocket layer in the package; use SSE or the HTTP protocol
directly. See [Durable streams guide](durable-streams.md).

### Cron

Rivet's cron guide schedules recurring work. Here, `durable.execution`
provides pure 5-field cron parsing and tick planning:

- `parse_cron` parses the expression.
- `next_after_ms` / `latest_at_or_before_ms` compute ticks.
- `plan_cron_tick` applies `.Latest` or `.Skip { grace_ms }`.
- `fire_key` gives each tick a deterministic run key.

Your process owns the scheduler loop and `last_fired_ms` state. See
[Recipes: cron](recipes.md#scheduled-cron-jobs).

### Human-in-the-loop

Rivet's human-in-the-loop guides wait for an external decision. Here, use a
workflow signal:

- Handler calls `ctx.wait_for("approve", deadline_ms)`.
- The run returns `Sleeping` with `until_ms`.
- An external caller invokes `signal_workflow(e, key, "approve", payload, now_ms)`.
- The scheduler calls `run_workflow` again to resume.

For lower-level runs, use `Engine.signal` and `RunCtx.await_signal`. See
[Recipes: approval](recipes.md#human-in-the-loop-approval).

### Webhooks

Rivet's webhook guides deliver events to external services. Here,
`durable.stream` subscriptions support:

- `pull-wake` subscriptions that write wake records to a wake stream for
  workers to claim/ack/release.
- `webhook` subscriptions with Ed25519-signed callbacks, retry with backoff, and
  auto-ack when the callback returns `{"done":true}`.

Stream-level authorization and TLS are left to the embedding server. See
[Durable streams guide](durable-streams.md).

### State machines and actors

Rivet actors are addressable stateful units. The closest pure-Blood building
block is `xstate.ActorSystem`: deterministic, host-driven actors with
mailboxes, spawn/invoke, virtual timers, `sendTo`, `emit`, and recorded
effects. It is not a network actor runtime; pair it with `durable.stream` or
`durable.execution` if you need durable transport or crash recovery.

## What is intentionally not ported

- A hosted control plane, dashboard, or cloud runtime.
- A JavaScript/TypeScript execution environment or arbitrary expression
  evaluation. `xstate` expressions are JSON AST values.
- SQLite-backed actor storage or a built-in database layer. Use the
  file-backed engines or provide your own storage around the engines.
- A network actor mesh or RPC layer. Use `durable.stream` HTTP/SSE or your own
  transport.
- Built-in TLS, authentication, or stream-level authorization. The HTTP layer
  is the seam; terminate TLS in front or wrap the server.
- Observables, framework adapters, the XState inspector, SCXML, and
  `xstate/store`.

## Choosing the closest equivalent

| You are building... | Start with |
| --- | --- |
| A durable multi-step job with retries and crash recovery | `durable.workflow` |
| A low-level leased worker or custom scheduler | `durable.execution` |
| An event log, journal, SSE feed, or webhook fan-out | `durable.stream` |
| A UI/agent/process state machine with guards and timers | `xstate` |
| A workflow that also exposes live progress to clients | `durable.workflow` + `durable.stream` |
| A statechart whose transitions should be durable side effects | `xstate` for the model + `durable.execution`/`durable.workflow` for effects |
