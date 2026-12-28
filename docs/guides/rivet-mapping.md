# Rivet docs and guides mapped to bloody-durable

These packages follow the shapes in [Rivet's documentation](https://rivet.dev/docs/)
and [guides](https://rivet.dev/guides/): stateful actors, durable steps,
replayable workflows, schedules, realtime streams, and human-in-the-loop
signals. The pinned source and contract status live in
[`parity/contract.json`](../../parity/contract.json).

This repository is not a hosted platform. It has no control plane, dashboard,
JavaScript runtime, or network actor mesh. `durable.sql` gives each actor its
own SQLite database through Blood's built-in `sql`, `sql.sqlite`, and `bsqlite`
packages. `durable.host` adds an in-process actor HTTP API, webhook listener and
journaled agent turns. Engines are deterministic, time is passed in as
`now_ms`, and storage is in memory or file-backed. The contract tracks one
Rivet surface, `execution.leases-parks`, as `full`; the other topics below
are adapted library features with the limits stated here.

## Rivet docs page map

| Rivet docs page | Local task | Where to start | Difference |
| --- | --- | --- | --- |
| Actors overview and quickstart | Define an actor type and call it by type and key | [Durable actors guide](durable-actors.md#actor-quick-start) | Plain Blood handler and `ActorDef`, not `actor(...)` in TypeScript. |
| Actions | `ActorSystem.call`, `action`, `send`; nested action names as method strings such as `users.add` | [Durable actors guide](durable-actors.md#call-verbs) | One call runs at a time and later calls queue. Rivet actions can run in parallel and interleave at `await`. |
| Keys, input, state | `ActorDef.new`, `actor_id`, `ActorCtx.state`, `ActorCtx.input`, `set_state` | [Durable actors guide](durable-actors.md#model) | State is a string in memory or `actors.json`. Each actor also has its own SQLite file through `durable.sql.actor_db_path`; build compound keys as strings or a typed key prefix. |
| Errors and types | `ActorError` codes, `Result`, `Refined` input checks | [Durable actors guide](durable-actors.md#retries) | There is no `UserError` metadata type; use error codes and JSON in `ActorError.message`. |
| Events, connections, realtime | `durable.stream` append, catch-up, long-poll, SSE, subscriptions, and the `ws_serve` WebSocket bridge | [Durable streams guide](durable-streams.md) | `ws_serve` maps `/ws/{stream-path}` frames to stream append/read, but there is no `connect()` broadcast or presence service. Use SSE, long-poll, WebSockets, or host HTTP routes. |
| Schedule | `ActorSystem.schedule_call`, `cancel_schedule`, `tick`; cron via `durable.execution` | [Durable actors guide](durable-actors.md#schedules) and [Recipes: cron](recipes.md#scheduled-cron-jobs) | Explicit `now_ms` drives calls. No timezone-aware actor cron binding. |
| Workflows | `WorkflowDef`, `WfCtx`, `run_workflow`, `run_registered`, `run_workflow_saga` | [Durable workflows guide](durable-workflows.md) | One worker pass per `run_workflow` call. A scheduler drives sleeps and wakes. |
| Lifecycle | `ActorSystem.register`, `create`, `delete`, `view`, `revert`, blocked actors | [Durable actors guide](durable-actors.md#read-and-inspect) | No `onWake`, `onSleep`, `onDestroy`, or connection hooks. Register before calls; read or delete actors explicitly. |
| Fork | `ActorSystem.fork` and `CallOptions.phantom_id` | [Durable actors guide](durable-actors.md#snapshots-updates-and-forks) | Copy fork to a new id; `phantom_id` routes calls to the fork record. |
| Testing | `blood test`, examples, `durable/actors/verify_tests.blood`, `durable/stream/verify_tests.blood` | [Testing and verification](testing-and-verification.md) | Blood tests and model/property checks, not the `rivetkit` test harness. |
| Request handlers, HTTP server, requests | `durable.host.HostExchange`, `durable.stream.DurableStreamsApp` or `DurableStreamsExchange` | [Host services guide](host-services.md), [Durable streams guide](durable-streams.md#http-server) | `HostExchange` serves actor call, view, history, promise, webhook and agent routes. OpenAPI generation and custom routers are not included. |
| Authentication, JWT, permissions, CORS | `HostExchange` optional bearer token; embedding server and subscription bearer tokens/JWKS | [Host services guide](host-services.md), [Durable streams guide](durable-streams.md#subscriptions-and-webhooks) | `ActorHost.New` accepts one bearer token for `/actors/*`, `/actors/*/promises`, `/agents/*`; JWT issuance, per-actor permissions, custom CORS policy and multi-tenant policies are host concerns. Subscription claim/callback tokens and webhook signatures are included. |
| SQLite, Drizzle, profiling | Per-actor SQLite with `durable.sql`; journaled SQL with `step_exec` / `step_query` | [Durable actors guide](durable-actors.md), [`durable.sql`](../../durable/sql/README.md) | Blood ships `sql`, `sql.sqlite`, and `bsqlite`. `durable.sql` puts each actor's database at `<root>/actors/<type>/<id>.sqlite`. There is no Drizzle ORM or profiling UI. |
| Durable agents, agent SDKs, secure code execution, MCP | `durable.host` agent turns and LLM helpers plus `durable.workflow`, `durable.stream`, and `xstate` | [Host services guide](host-services.md) | `HostExchange` journals OpenAI-compatible chat turns; `llm_tool_loop` and `llm_journaled_tool_loop` run tool loops with replay. No model gateway, agent sandbox, code generator, or MCP service. |
| Deploy, workers, pools, limits, observability | Build a Blood binary; choose memory or file storage; use event and history queries; use `durable.deploy` for a `golem.yaml` subset and local plan/manifest CLI | [Getting started](getting-started.md), [Durable execution guide](durable-execution.md), and [`durable.deploy`](../../durable/deploy/README.md) | No cloud control plane, dashboard, or autoscaling pool. |
| Registry and configuration | Register definitions in code with `ActorDef`, `WorkflowDef`, and `setup`; `durable.deploy` reads actors from a `golem.yaml` subset | [Durable actors guide](durable-actors.md), [Durable workflows guide](durable-workflows.md), and [`durable.deploy`](../../durable/deploy/README.md) | No workflow registry file or hosted routing. |

## Rivet guide topics

Rivet's 37 guides fall into these groups. Use the linked local guide to build
the same kind of app in Blood.

| Rivet guide group | Guides in this group | Local starting point |
| --- | --- | --- |
| Agents | durable AI agents, personal agent, subagents, multi-agent system, agent workflows, AI workflows | [Host services guide](host-services.md), [Durable workflows guide](durable-workflows.md), [XState guide](xstate.md). `durable.host` journals chat turns against an OpenAI-compatible endpoint and provides direct and journaled tool loops; no multi-agent mesh. |
| Agent coordination | agent-to-agent, agent schedules, branch conversations | `durable.actors` calls and queues, workflow signals, `durable.stream` streams. There is no network actor mesh or hosted RPC. |
| Workflows and background jobs | workflows, cron jobs, webhook delivery | [Durable workflows guide](durable-workflows.md), [Durable execution guide](durable-execution.md), [Recipes: cron](recipes.md#scheduled-cron-jobs) |
| Realtime and multiplayer | chat room, collaborative text editor, games and multiplayer apps | [Durable streams guide](durable-streams.md#sse) with JSON mode, SSE, subscriptions, the `ws_serve` WebSocket bridge, and `xstate` for local state. No `connect()` broadcast or presence service. |
| Human-in-the-loop and webhooks | human-in-the-loop, handle webhooks, webhook delivery, connect Slack/Discord/GitHub/Linear | [Recipes: approval](recipes.md#human-in-the-loop-approval), [Recipes: webhooks](recipes.md#reliable-webhook-fan-out). Write connectors as Blood HTTP functions and journaled steps. |
| Coding agents and sandboxes | run Claude Code, run Codex, run OpenCode, run AMP, agent sandboxes | No local guide. Host the runtime outside these packages and call it through a durable step. |
| Data and multi-tenant apps | per-tenant database, app examples | `durable.sql` per-actor SQLite, `durable.stream` stream paths, actor type/id keys, or actor state. |

## Concept map

| Rivet concept or topic | In bloody-durable | Where to start |
| --- | --- | --- |
| Actor as a stateful, addressable unit | `durable.actors` for durable actors; `xstate.ActorSystem` for in-process statechart actors | [Durable actors guide](durable-actors.md), [XState guide](xstate.md) |
| Actions and keys | `ActorSystem.call`, `action`, `send`; `(actor_type, actor_id)` names one actor | [Durable actors guide](durable-actors.md#call-verbs) |
| Workflows with durable steps | `durable.workflow` on `durable.execution` | [Durable workflows guide](durable-workflows.md) |
| Durable steps and replay | `WfCtx.step` / `RunCtx.step` journaled effects; `run_effect`; `ActorCtx.durable_step` for actors | [Durable workflows guide](durable-workflows.md#replay-and-pinning), [Durable execution guide](durable-execution.md#journal-and-recovery) |
| Sleeps and timers | `WfCtx.sleep`, `RunCtx.park`, `Engine.park_until`, `tick`, `recover`; XState virtual timers | [Durable execution guide](durable-execution.md), [XState guide](xstate.md#timers-invoke-routes-and-rejections) |
| Signals and approvals | `signal_workflow` + `WfCtx.wait_for`; `Engine.signal` + `RunCtx.await_signal`; actor promises | [Recipes: approval](recipes.md#human-in-the-loop-approval) |
| Cron and schedules | `parse_cron`, `next_after_ms`, `plan_cron_tick`, `fire_key`; `ActorSystem.schedule_call` | [Recipes: cron](recipes.md#scheduled-cron-jobs), [Durable actors guide](durable-actors.md#schedules) |
| Realtime streams and SSE | `durable.stream` live SSE with `DurableStreamsExchange`, `http.serve_exchange`, `Client.sse` | [Durable streams guide](durable-streams.md#sse) |
| Webhooks and fan-out | `__ds` subscriptions: `pull-wake` workers and Ed25519-signed `webhook` delivery | [Durable streams guide](durable-streams.md#subscriptions-and-webhooks) |
| Queues and logs | `durable.stream` offsets, producers, forks, TTL, subscriptions; actor FIFO call queue | [Durable streams guide](durable-streams.md), [Durable actors guide](durable-actors.md#call-verbs) |
| State machines | `xstate` JSON machines, guards, actions, parallel/history/choice states | [XState guide](xstate.md) |
| Crash recovery | File-backed `durable.execution.Engine` journal snapshots and per-run stream logs; `recover` | [Recipes: crash recovery](recipes.md#crash-recovery-and-replay) |
| Retries and backoff | `BackoffPolicy`, `plan_retry`, `step_retry`, workflow retry policy, actor retry policies | [Durable execution guide](durable-execution.md#retries-and-backoff) |
| Leases and fencing | `Engine.claim`, `heartbeat`, `settle`, `expire_lease`, `reconcile`, generation fences | [Durable execution guide](durable-execution.md#engine-level-leases-and-fences) |
| Saga compensation | `rollback_checkpoint`, `run_workflow_saga`, `plan_saga_rollback` | [Durable workflows guide](durable-workflows.md#saga-rollback) |
| History and observability | `Engine.events_for`, `Engine.effects_for`, `workflow_history`, `ActorSystem.history` | [Durable execution guide](durable-execution.md#journal-and-recovery) |
| Hosting and deployment | Build a Blood binary; choose memory or file storage; embed HTTP; terminate TLS in front | [Getting started](getting-started.md), [Durable streams guide](durable-streams.md#limits-and-notes) |

## Quick start shaped like Rivet

```blood
fn parse_u64(s: str, fallback: u64) -> u64 {
    try { std.num.parse_u64(s.clone())? } catch {
        std.Malformed { .. } => fallback,
        std.Overflow { .. } => fallback,
    }
}

fn counter(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    let cur: u64 = parse_u64(ctx.state.clone(), 0u64)
    let by: u64 = parse_u64(ctx.input.clone(), 0u64)
    ctx.set_state("${cur + by}")
    .Ok(ctx.state.clone())
}

provide { std.sys.MemFs } {
    let sys: durable.actors.ActorSystem = durable.actors.ActorSystem.new_memory()
    durable.actors.ActorSystem.register(
        mut sys, durable.actors.ActorDef.new("Counter", "0"))?
    let result: durable.actors.ActorCallResult = durable.actors.ActorSystem.call(
        mut sys, "Counter", "room-1", "add", "42", 1000u64,
        durable.actors.CallOptions.default(), counter)?
}
```

The local pattern for durable work is:

1. **Define the actor or workflow.** Register an `ActorDef` and a handler, or
   write `fn hello(mut ctx: durable.workflow.WfCtx) -> Result<str, str>`.
2. **Make effects durable.** Use `ctx.step` for workflow steps, `run_effect`
   for low-level effects, or `ActorCtx.host_call` / `durable_step` for actor
   calls. Replays return recorded results and reject changed input.
3. **Persist.** Use `Engine.new_file(root)` for runs and journals, or
   `ActorSystem.new_file(root)` for actors. `durable.stream.Engine.new_file`
   persists streams.
4. **Drive time and wakes.** Call `execute_run` or `run_workflow` again at or
   after `until_ms`, or use `tick` and `recover`. Actor waits resume with
   `tick`, `resume`, or `drain`.
5. **Expose progress.** Append workflow or actor progress to a stream and
   serve it with SSE or long-poll. Clients resume from `next_offset`.

## Workflows and background jobs

Rivet's [workflows page](https://rivet.dev/docs/actors/workflows/) defines a
workflow Actor with a `run` function and recorded steps. `durable.workflow`
mirrors the durable execution shape:

- Define a workflow with `workflow_def` and override version, attempts, or
  retry with `WorkflowDef.with_version`, `with_max_attempts`, and `with_retry`.
- Write `fn(mut WfCtx) -> Result<str, str>`. Use `ctx.step` for journaled
  effects, `ctx.sleep` for durable waits, `ctx.wait_for` for signals, and
  `ctx.rollback_checkpoint` for compensation.
- Run with `run_workflow`, `run_registered`, or `run_workflow_saga`.
- Read progress with `query_workflow` or `workflow_history`.

The main difference: `run_workflow` is one worker pass. Your scheduler calls
it again for sleeping runs or due wakes. See the
[Durable workflows guide](durable-workflows.md).

## Realtime and streams

Rivet's realtime guides push updates to clients. `durable.stream` provides:

- Catch-up, long-poll, and SSE reads.
- Live SSE with `DurableStreamsExchange` and `http.serve_exchange`.
- A typed `Client` over `http.Call`.
- JSON mode, producers, forks, TTL, and the `__ds` subscription control plane.

`durable.stream.ws_serve(port)` adds a WebSocket bridge on `/ws/{stream-path}`:
frames append to the stream and stream bytes return as binary frames. It has
no `connect()` broadcast or presence service. See the
[Durable streams guide](durable-streams.md#websocket-bridge).

## Cron, approvals, and webhooks

- **Cron:** parse with `parse_cron`, plan with `next_after_ms` or
  `latest_at_or_before_ms`, apply `.Latest` or `.Skip { grace_ms }` with
  `plan_cron_tick`, and key each tick with `fire_key`. The process owns the
  loop and `last_fired_ms`. See
  [Recipes: cron](recipes.md#scheduled-cron-jobs).
- **Human-in-the-loop:** a workflow handler calls `ctx.wait_for("approve",
  deadline_ms)` and returns `Sleeping` with `until_ms`. A caller signals with
  `signal_workflow`. Lower-level runs use `Engine.signal` and
  `RunCtx.await_signal`; actors use promises and `complete_promise` or
  `deliver_webhook`. See
  [Recipes: approval](recipes.md#human-in-the-loop-approval).
- **Webhooks:** `pull-wake` subscriptions write wake records to a wake stream
  for claim/ack/release workers. `webhook` subscriptions send Ed25519-signed
  callbacks with retry and auto-ack on `{"done":true}`. Stream-level auth and
  TLS stay in the embedding server. See
  [Recipes: webhooks](recipes.md#reliable-webhook-fan-out).

## What is intentionally not ported

- A hosted control plane, dashboard, registry file, or cloud runtime.
- A JavaScript or TypeScript execution environment. XState expressions are
  JSON AST values. Blood handlers are plain functions.
- Drizzle ORM, profiling, and hosted database services. `durable.sql` gives
  each actor a SQLite database with journaled `step_exec` / `step_query`
  helpers on top of Blood's `sql`, `sql.sqlite`, and `bsqlite` packages.
- A hosted actor HTTP gateway, `connect()` WebSocket broadcast, or presence
  service. `durable.host` provides an in-process `HostExchange` and
  `durable.stream.ws_serve` provides a stream WebSocket bridge; bind your own
  HTTP server for custom routes and hosted policy.
- Built-in TLS, JWT issuance, CORS, authentication, or stream-level
  authorization. `durable.stream` ships subscription bearer tokens, JWKS, and
  webhook signatures; the host owns stream auth and TLS.
- Observables, framework adapters, the XState inspector, SCXML, and
  `xstate/store`.
- The `rivetkit` client SDK, runtime, and deployment commands.

## Choose the closest equivalent

| You are building... | Start with |
| --- | --- |
| Addressable durable actors with call, action, and send verbs | `durable.actors` |
| A durable multi-step job with retries and crash recovery | `durable.workflow` |
| A low-level leased worker or custom scheduler | `durable.execution` |
| An event log, journal, SSE feed, or webhook fan-out | `durable.stream` |
| A UI, agent, or process state machine with guards and timers | `xstate` |
| A workflow that also exposes live progress to clients | `durable.workflow` + `durable.stream` |
| An actor with durable stream reader/writer I/O | `durable.actors` + `durable.stream` |
| A statechart whose transitions should be durable side effects | `xstate` for the model + `durable.execution` or `durable.workflow` for effects |

For the full surface status and gaps across all four projects, read
[Upstream docs parity](upstream-parity.md).
