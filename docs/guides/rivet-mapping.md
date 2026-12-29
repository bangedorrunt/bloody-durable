# Rivet docs and guides mapped to bloody-durable

`bloody-durable` ports the Rivet Actors and Workflows model into a unified
actor runtime. The guides follow the [Rivet docs](https://rivet.dev/docs/) and
[guides](https://rivet.dev/guides/) order and terms. Rivet is the primary
model. Golem ideas add complements, not a second runtime.

The library is not a hosted platform. It has no control plane, dashboard,
JavaScript runtime, or network actor mesh. Engines take time as `now_ms`.
Storage is memory or local files. The pinned source and status live in
[`parity/contract.json`](../../parity/contract.json).

## Rivet docs page map

| Rivet docs page | Local task | Where to start | Difference |
| --- | --- | --- | --- |
| Actors overview and quickstart | Define an actor type and call it by type and key | [Actors guide: quick start](durable-actors.md#quick-start) | Plain Blood handler and `ActorDef`; no `actor(...)` in TypeScript. |
| Actions | `ActorRuntime.call_action`, `ActorRef.action`, `ActorRef.dispatch` | [Actors guide: actions and concurrency](durable-actors.md#actions-and-concurrency) | Actions run in parallel and park at waits. Dotted action names are strings. |
| Keys, input, state | `ActorRuntime.get_or_create`, `ActorRef`, `ctx.key`, `ctx.state`, `ctx.set_state` | [Actors guide: keys and lookup](durable-actors.md#keys-and-lookup) | Keys are a list of strings. Empty key maps to `"default"`; other keys hash with `opaque_id`. State is a string or per-actor SQLite. |
| Errors and types | `ActorError` codes, `Result`, `Refined` input checks | [Actors guide](durable-actors.md) and [Golem complements](#golem-complements) | Use error codes and JSON text in `ActorError.message`. No `UserError` metadata type. |
| Lifecycle | `ActorBehavior` hooks, `wake_actor`, `sleep_actor`, `destroy_actor`, `migrate_actor` | [Actors guide: lifecycle hooks](durable-actors.md#lifecycle-hooks) | Hooks are stored Blood functions. `ActorRuntime` runs hook order on create, wake, sleep, destroy, fork, and migrate. |
| Events, connections, realtime | `connect`, `disconnect`, `deliver_connection_event`, `ctx.broadcast`, `ctx.send_event`, `events_for`; `durable.stream` for SSE and WebSocket | [Actors guide: connections and events](durable-actors.md#connections-events-and-realtime) | Connections and event queues persist. `HostExchange` projects actor events to actor-scoped streams with idempotent `Stream-Seq`. `durable.stream` adds append-only logs, long-poll, SSE, and a WebSocket bridge. |
| Schedule | `ctx.schedule_after`, `ctx.schedule_at`, `cron_every`, `cron_set`, `ActorRuntime.tick`; cron history and CRUD | [Actors guide: schedules and cron](durable-actors.md#schedules-and-cron) | A scheduler drives time with explicit `now_ms`. Five-field UTC cron and fixed intervals are built in. |
| SQLite | `ActorCtx.db_*` effects, `WorkflowContext.db_*` effects, `actor_*` helpers, `fork` copies database files | [Actors guide: SQLite](durable-actors.md#sqlite) | Each actor gets `<root>/actors/<type>/<id>.sqlite`. Actor SQL effects record once and replay; workflow SQL saves a pending effect before running and is at least once across crashes. No Drizzle ORM or profiling UI. |
| Workflows | `ActorDef.workflow`, `WorkflowContext`, `start_workflow`, `resume_workflow`, `signal_workflow`, `queue_send`, `cancel_workflow`, `tick_workflows`, `workflow_history`, `workflow_inspect` | [Workflows guide](durable-workflows.md) | Workflows are actor mode `run`. Steps support retries, backoff, and timeouts; effects use scopes and occurrences; queues, join, race, scoped loops, rollback callbacks, progress events, and inspection are included. A host drives due runs with `tick`. The older `durable.workflow` package stays for legacy code. |
| Fork and phantom calls | `ActorSystem.fork`, `ActorFork`, `CallOptions.phantom_id` | [Actors guide: state and vars](durable-actors.md#state-and-vars) | Fork copies the record, vars, and SQLite files, then wakes the copy with `onFork`. |
| Testing | `blood test durable.actors`, `examples/rivet_live` | [Testing and verification](testing-and-verification.md) | Blood tests and a live runnable example. No `rivetkit` test harness. |
| Request handlers, HTTP server, requests | `durable.host.HostExchange`, `durable.stream.DurableStreamsApp` and `DurableStreamsExchange` | [Host services guide](host-services.md) | `HostExchange` serves actor call, view, history, promise, webhook, workflow, queue, fork, delete, tick, session, and legacy agent routes. It loads persisted state, ticks on each route, and drives workflows. Register `HostWorkflowHandler` for workflow code. No OpenAPI or custom router layer. |
| Authentication, JWT, permissions, CORS | `HostExchange` bearer token (actor, session, and agent routes); actor-scoped stream routes require an existing actor; stream subscription tokens, JWKS, and webhook signatures | [Host services guide](host-services.md) and [Durable streams guide](durable-streams.md#subscriptions-and-webhooks) | The host owns JWT issuance, per-actor policy, CORS, and tenant rules. |
| Durable agents, agent SDKs, secure code execution, MCP | `durable.host` durable `AgentSession` actors, `ToolExecutor`, session routes, and LLM helpers; actor workflows, streams, and statecharts | [Host services guide](host-services.md#agent-sessions) | Sessions persist actor state, replay request ids, steer, spawn child sessions, mirror turns to SQLite, and project delta/message events. Legacy turns use the Engine journal. No model gateway, sandbox, code generator, MCP client, or token streaming. |
| Deploy, workers, pools, limits, observability | Build a Blood binary; `durable.deploy` reads a `golem.yaml` subset and writes a local plan; actor history and workflow history | [Getting started](getting-started.md) and [Durable execution guide](durable-execution.md) | No cloud control plane, autoscaling pool, or hosted metrics service. |
| Registry and configuration | Register definitions in code with `ActorDef` and `ActorRuntime.define`; `durable.deploy` reads actors from YAML | [Actors guide](durable-actors.md) and [Workflows guide](durable-workflows.md) | No hosted routing registry. |

## Rivet guide topics

Rivet's guides group into these app patterns. The local guides cover the same
jobs in Blood.

| Rivet guide group | Local starting point |
| --- | --- |
| Agents | [Host services guide](host-services.md#agent-sessions), [Workflows guide](durable-workflows.md), [XState guide](xstate.md). `durable.host` runs durable sessions with tools, steering, child sessions, and streamed events. |
| Agent coordination | Actor keys and actions, actor workflows with signals, actor events, and `durable.stream`. No network actor mesh. |
| Workflows and background jobs | [Workflows guide](durable-workflows.md) and [Recipes](recipes.md). Steps, per-step retries/backoff/timeouts, sleeps, signals, durable queues, join/race/scoped loops, rollback compensation, SQL effects, progress events, inspection, cron, and retry history. |
| Realtime and multiplayer | Actor connections and events, `durable.stream` SSE and JSON mode, subscriptions, and the WebSocket bridge. |
| Human-in-the-loop and webhooks | Workflow signals and waits, actor promises and webhooks, `HostExchange` webhook routes, and HTTP steps in Blood. |
| Coding agents and sandboxes | No local guide. Run the sandbox outside this library and call it through a durable step. |
| Data and multi-tenant apps | Per-actor SQLite, actor keys, actor vars, and stream paths. |

## Concept map

| Rivet concept | Local API |
| --- | --- |
| Actor | `ActorRuntime`, `ActorDef`, `ActorBehavior`, `ActorRef` |
| Action | `ActorRef.action`, `ActorRef.dispatch`, `ActorRuntime.call_action` |
| Key | `ActorRuntime.get_or_create`, `ActorRuntime.get`, `actor_id_from_key`, `ctx.key` |
| State | `ctx.state`, `ctx.set_state`, `ActorRef.state`, `ActorRef.view` |
| Lifecycle | `onMigrate`, `onCreate`, `onFork`, `createVars`, `onWake`, `onSleep`, `onDestroy` |
| Connection and event | `connect`, `disconnect`, `deliver_connection_event`, `ctx.broadcast`, `ctx.send_event`, `events_for` |
| Schedule and cron | `ctx.schedule_after`, `ctx.schedule_at`, `ActorRuntime.cron_*`, `ActorRuntime.tick` |
| SQLite | `ctx.db_*`, `WorkflowContext.db_*`, `actor_*`, `fork` |
| Workflow | `ActorDef.workflow`, `WorkflowContext`, `start_workflow`, `resume_workflow`, `signal_workflow`, `queue_send`, `workflow_history`, `workflow_inspect` |
| Durable step and replay | `WorkflowContext.step`, `step_with`, `try_step`, `try_step_with`, `ActorCtx.durable_step`, `host_call`, SQL effects |
| Sleep | `WorkflowContext.sleep`, `sleep_until`, `ActorCtx.sleep`, `sleep_ms`, `ActorRuntime.tick` |
| Signal | `WorkflowContext.wait_for`, `signal_workflow`, `ActorCtx.new_promise`, `await_promise` |
| Queue | `WorkflowContext.queue_next*`, `ActorRuntime.queue_send`, `ActorCtx.queue_send` |
| Join, race, loop | `WorkflowContext.join`, `race`, `scoped_loop`, `WorkflowBranch`, `WorkflowLoopAction` |
| Retry and timeout | `WorkflowStepOptions`, `step_with`, `try_step_with` |
| Rollback | `WorkflowContext.checkpoint`, `rollback_checkpoint`, `rollback`, `step_rollback` |
| HTTP request handler | `durable.host.HostExchange`, `durable.stream.DurableStreamsApp` |
| Agent session | `durable.host.ActorHost` session routes, `AgentSession` actor, `ToolExecutor` |
| Realtime | `durable.stream` SSE, long-poll, WebSocket, subscriptions; actor events |
| History | `ActorSystem.history`, `ActorRuntime.workflow_history`, `cron_history`, `events_for` |

## Golem complements

Golem patterns add useful tools on top of the Rivet actor model. They stay in
the same runtime or in supporting packages and do not change Rivet keys,
actions, steps, or workflows:

- **Promises and webhooks:** `ActorCtx.new_promise`, `await_promise`,
  `complete_promise`, `HostExchange` webhook routes.
- **Retries and refined input:** `RetryPolicy`, `RetryRule`,
  `ActorCtx.retry_with`, `Refined.validate`.
- **Snapshots, updates, and revert:** `snapshot_now`, `restore_snapshot`,
  `update_actor`, `update_actor_replay`, `revert`, blocked actors.
- **Fork and phantom calls:** `ActorSystem.fork`, `CallOptions.phantom_id`. Fork copies SQLite on first database use.
- **Read-only cache:** `CallOptions.read_only`, TTL, cache invalidation, and
  side-effect blocking.
- **Checkpoints and rollback:** actor workflow `checkpoint`, `rollback_checkpoint`,
  `rollback`, and `step_rollback` callbacks; legacy saga rollback in
  `durable.workflow`.
- **Streams reader and writer:** `DurableReader`, `DurableWriter`, HTTP
  variants, producer epochs, and gap repair.
- **Host, deploy, and agent helpers:** `durable.host` HTTP routes, durable
  agent sessions, journaled agent turns, LLM loop helpers, and the local
  `golem.yaml` deploy CLI.
- **Low-level durable execution:** `durable.execution` grants, fences, leases,
  parks, and journals for custom workers.

## Quick start shaped like Rivet

```blood
fn counter(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    let cur: u64 = try { std.num.parse_u64(ctx.state.clone())? } catch {
        std.Malformed { .. } => 0u64,
        std.Overflow { .. } => 0u64,
    }
    let by: u64 = try { std.num.parse_u64(ctx.input.clone())? } catch {
        std.Malformed { .. } => 0u64,
        std.Overflow { .. } => 0u64,
    }
    ctx.set_state("${cur + by}")
    .Ok(ctx.state.clone())
}

provide { std.sys.Clock.Live, std.sys.MemFs } {
    let rt: durable.actors.ActorRuntime = durable.actors.ActorRuntime.new_memory()
    let def: durable.actors.ActorDef = durable.actors.ActorDef.new("Counter", "0")
    let _ = durable.actors.ActorRuntime.define(mut rt, def, durable.actors.ActorBehavior.actions(counter))?
    let a: durable.actors.ActorRef = durable.actors.ActorRuntime.get_or_create(
        mut rt, "Counter", ["room-1"], "", 1000u64)?
    let res: durable.actors.ActorCallResult = durable.actors.ActorRef.action(
        a.clone(), mut rt, "add", "42", 1000u64,
        durable.actors.CallOptions.default(), counter)?
}
```

## What is intentionally not ported

- A hosted control plane, dashboard, cloud registry, or deployment service.
- A JavaScript or TypeScript runtime or `rivetkit` actor SDK.
- A network actor mesh or built-in RPC transport.
- Drizzle ORM, a hosted SQL service, or profiling UI.
- JWT issuance, per-actor permissions, CORS policy, or multi-tenant policy.
- A hosted HTTP gateway or OpenAPI generator.
- Observables, framework adapters, the XState inspector, or SCXML.
