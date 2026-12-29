# durable.actors

Rivet Actors and Workflows in pure Blood 0.0.25. One runtime holds keyed
actors, parallel actions, lifecycle hooks, connections, events, schedules,
cron jobs, per-actor SQLite, and actor workflows. Golem ideas add complements
such as snapshots, fork, retries, promises, and read-only caches.

Start with the [golden-path example](../../examples/golden_path/README.md) or
the [Rivet live example](../../examples/rivet_live/main.blood). Read the
[actors guide](../../docs/guides/durable-actors.md),
[workflows guide](../../docs/guides/durable-workflows.md), and
[Rivet mapping](../../docs/guides/rivet-mapping.md).

## Main API

- **Runtime:** `ActorRuntime.new_memory`, `new_file`, `load`, `save`, `define`,
  `register`, `tick`, `fork` (via `ActorSystem.fork`), `destroy_actor`.
- **Keys:** `get_or_create`, `get`, `call_key`, `actor_id_from_key`,
  `ActorRef.action`, `dispatch`, `view`, `state`, `sleep`.
- **Lifecycle:** `ActorBehavior` hooks `on_migrate`, `on_create`, `on_fork`,
  `create_vars`, `on_wake`, `on_sleep`, `on_destroy`, `on_before_connect`,
  `on_connect`, `on_disconnect`, `on_event`, `on_before_action_response`.
  `wake_actor`, `sleep_actor`, `destroy_actor`, `migrate_actor`.
- **Actions:** parallel active calls park in `waiting` while they sleep, await
  a promise, or run a SQL effect. `CallOptions` adds idempotency keys, trigger
  mode, read-only cache, schedules, phantom ids, connections, and fire info.
  Read-only calls block every mutation helper with `READ_ONLY_SIDE_EFFECT`;
  mutations clear the cache.
- **Connections and events:** `connect`, `disconnect`,
  `deliver_connection_event`, `connections_for`, `events_for`,
  `ActorCtx.broadcast`, `send_event`.
- **Schedules and cron:** `ActorCtx.schedule_after`, `schedule_at`,
  `ActorRuntime.cron_every`, `cron_set`, `cron_list`, `cron_get`,
  `cron_delete`, `cron_history`, `scheduled_for`, `cancel_scheduled`.
  Schedule helpers return `""` at `max_schedules`; the runtime ignores extra
  pending schedules. `cron_set` accepts a timezone and cron runs hold a lease;
  a second host cannot run the same tick twice.
- **SQLite:** `ActorCtx.db_exec`, `db_exec_script`, `db_migrate`, `db_query`,
  `db_scalar_i64`, `db_scalar_text`, `db_transaction` record SQL effects.
  `actor_exec`, `actor_query`, `actor_migrate`, `actor_sql_check`, and
  `actor_transaction` run direct helpers. Databases live at
  `<root>/actors/<type>/<id>.sqlite`.
- **Workflows:** set `ActorDef.workflow = true` and `ActorBehavior.run`.
  `WorkflowContext` has `step`, `step_with`, `try_step`, `try_step_with`,
  `step_rollback`, `sleep`, `sleep_until`, `wait_for`, `queue_next`,
  `queue_next_timeout`, `queue_next_batch`, `queue_next_any`,
  `queue_next_batch_any`, `join`, `race`, `scoped_loop`, `checkpoint`,
  `rollback_checkpoint`, `rollback`, `version_at_least`, `set_state`,
  `set_vars`, `db_*`, `broadcast`, and `schedule_after`. Runtime methods:
  `start_workflow`, `start_workflow_with`, `resume_workflow`,
  `resume_workflow_with`, `signal_workflow`, `signal_workflow_with`,
  `queue_send`, `queue_send_with`, `cancel_workflow`, `tick_workflows`,
  `tick_workflows_with`, `workflow_history`, `workflow_inspect`. Steps and
  waits key effects by scope, name, and occurrence so loops and branches can
  reuse names. `WorkflowStepOptions` adds step retries, backoff, and timeout
  deadlines. `step_rollback` callbacks compensate rollback steps on explicit
  rollback or terminal failure. Waits and replay loops do not use retry
  attempts; failed step results replay from the record.
- **Retries:** `ActorCtx.retry_with` and `ActorCtx.retry_about` record the
  attempt result and absolute wake time in the actor replay log, so retries
  survive restart.
- **Legacy core:** `ActorSystem.call`, `register`, `action`, `send`, replay
  log helpers, snapshots, updates, revert, fork, retries, and `Refined`.
  `ActorRuntime` wraps this core in a portable record store.

## Files

| File | Role |
| --- | --- |
| `types.blood` | Errors, defs, behavior hooks, records, contexts, bounds, workflow and cron types |
| `runtime.blood` | `ActorSystem`, `ActorRuntime`, lifecycle, actions, SQL resume, events, cron, schedules |
| `workflow.blood` | `WorkflowContext`, workflow runner, signals, queues, join/race/loop, step retries/timeouts, rollback callbacks, history/inspect, progress events, SQL effects |
| `ctx.blood` | Handler context, replay steps, promises, waits, emits, schedules, cron helpers |
| `sql.blood` | Per-actor SQLite helpers, lazy fork copy, transactions, deferred SQL effects |
| `cron.blood` | Five-field UTC cron parser, timezone shift, and next-fire math |
| `retry.blood`, `retry_ctx.blood` | Golem-style retry policies and durable in-call retry |
| `schema.blood` | Refined input checks |
| `actors_tests.blood` | Legacy core behavior tests |
| `rivet_tests.blood` | Keys, lifecycle, concurrency, SQLite, workflows, cron, events, restarts |
| `verify_tests.blood` | ActorSpec model, mutation gates, and properties |

## Quick start

```blood
fn add_handler(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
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
    let _ = durable.actors.ActorRuntime.define(
        mut rt, def, durable.actors.ActorBehavior.actions(add_handler))?
    let a: durable.actors.ActorRef = durable.actors.ActorRuntime.get_or_create(
        mut rt, "Counter", ["c1"], "", 1000u64)?
    let res: durable.actors.ActorCallResult = durable.actors.ActorRef.action(
        a.clone(), mut rt, "add", "2", 1000u64,
        durable.actors.CallOptions.default(), add_handler)?
}
```

Call and action functions need `std.sys.Clock` and `std.sys.Fs`. Tests provide
`std.sys.Clock.Live` and `std.sys.MemFs`. Programs use their host services.

## Storage layout

`ActorRuntime.new_file(root)` writes:

- `<root>/meta.json`: defs, schedules, vars, connections, and stream
  projection cursor.
- `<root>/events.json`: actor event log and connection event queues.
- `<root>/records/<type>/<id>.json`: one JSON record per actor.
- `<root>/actors/<type>/<id>.sqlite`: per-actor SQLite files.

A save writes only actors marked dirty. A legacy `<root>/actors.json`
snapshot still loads when no bundle exists. Fork writes the new record at once
and copies the SQLite file on first database use, then removes the fork
marker. `actor_transaction` wraps several statements in one SQLite
transaction. `ActorRuntime.load` and query APIs read persisted records before
they return a view.

## Behavior notes

- Engines take `now_ms`; they do not read a wall clock.
- After a restart, define actor defs and behaviors again before calls. `load`
  runs first when a read API needs files.
- A host must call `ActorRuntime.tick` or `ActorHost.tick` for timers,
  schedules, cron jobs, and due workflows.
- State changes before a wait persist. On resume the runtime keeps changes
  from other actions that ran during the wait.
- Actor SQL effects run once and replay from the record. Workflow SQL
  effects save a pending effect before execution, then save the result. A
  crash between execution and the result save repeats the SQL statement, so
  workflow SQL is at least once; write idempotent SQL.
- Workflow side-effect broadcasts and schedules record once per call index.
  Steps, sleeps, signals, queue waits, and scoped branch/loop effects use
  occurrence keys.
- A workflow retry counts real attempts, not replay loops. Signals and queue
  messages clear or satisfy pending waits at once.
- Fork copies the record, vars, and SQLite database on first use. Calls with
  `CallOptions.phantom_id` route to the fork record.
- Bounds: `MAX_ACTOR_EVENTS` 4096, `MAX_CONNECTION_EVENTS` 4096,
  `MAX_COMPLETED_CALLS` 2048, `MAX_CACHE_ENTRIES` 256,
  `MAX_OPLOG_STORED_ENTRIES` 2048, `MAX_CRON_HISTORY` 100,
  `MAX_WORKFLOW_SIGNALS` 256, `MAX_WORKFLOW_EFFECTS` 4096,
  `MAX_WORKFLOW_REPLAY_STEPS` 8192, `MAX_WORKFLOW_QUEUE_MESSAGES` 4096,
  `MAX_WORKFLOW_QUEUE_MESSAGE_SIZE` 1048576, `MAX_WORKFLOW_CHECKPOINTS` 256,
  `MAX_WORKFLOW_BRANCHES` 64, `MAX_WORKFLOW_LOOP_ITERATIONS` 1000000,
  `MAX_CONNECTIONS` 1024, and `MAX_TERMINAL_SCHEDULES` 256. Retained oplog
  entries keep monotonic `seq`.
  `CRON_DEFAULT_LEASE_MS` is 60000. Disconnect and destroy drop the
  connection event queue; destroy also drops the actor event bucket.
- `ActorOptions` enforces `max_schedules`, `max_queue_size`,
  `max_queue_message_size`, and `parallel_actions`. Timing limits are passed
  as `now_ms`.
- The legacy `ActorSystem` still runs one call at a time in FIFO order. New
  code should use `ActorRuntime`.

Run `blood test durable.actors` and
`blood run examples_rivet_live.main`.

For the older workflow layer over `durable.execution`, see
[`durable/workflow`](../workflow/README.md).
