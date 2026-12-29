# Actors

`durable.actors` is the main runtime in `bloody-durable`. The guide follows
the [Rivet Actors docs](https://rivet.dev/docs/actors/) and patterns. One
runtime holds keys, actions, lifecycle hooks, connections, events, schedules,
cron jobs, per-actor SQLite, and actor workflows.

Time is explicit. Pass `now_ms` on every call. Storage is memory or local
files. Handlers are plain Blood functions. There is no JavaScript runtime.

Start with the [golden-path example](../../examples/golden_path/README.md) or
the [Rivet live example](../../examples/rivet_live/main.blood). For upstream
mapping, read [Rivet mapping](rivet-mapping.md) and
[upstream parity](upstream-parity.md).

## Quick start

```blood
fn parse_u64(s: str, fallback: u64) -> u64 {
    try { std.num.parse_u64(s.clone())? } catch {
        std.Malformed { .. } => fallback,
        std.Overflow { .. } => fallback,
    }
}

fn counter(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    if ctx.method == "add" {
        let cur: u64 = parse_u64(ctx.state.clone(), 0u64)
        let by: u64 = parse_u64(ctx.input.clone(), 0u64)
        ctx.set_state("${cur + by}")
        return .Ok(ctx.state.clone())
    }
    .Ok(ctx.state.clone())
}

provide { std.sys.Clock.Live, std.sys.MemFs } {
    let rt: durable.actors.ActorRuntime = durable.actors.ActorRuntime.new_memory()
    let def: durable.actors.ActorDef = durable.actors.ActorDef.new("Counter", "0")
    let behavior: durable.actors.ActorBehavior = durable.actors.ActorBehavior.actions(counter)
    let _ = durable.actors.ActorRuntime.define(mut rt, def, behavior)?
    let a: durable.actors.ActorRef = durable.actors.ActorRuntime.get_or_create(
        mut rt, "Counter", ["tea"], "", 1000u64)?
    let res: durable.actors.ActorCallResult = durable.actors.ActorRef.action(
        a.clone(), mut rt, "add", "40", 1000u64,
        durable.actors.CallOptions.default(), counter)?
}
```

Tests provide `Clock.Live` and `MemFs`. A normal program needs
`std.sys.Clock`, `std.sys.Fs`, and `std.sys.Stdio` as its host provides them.
Use `ActorRuntime.new_file(root)` to persist actors, workflows, vars,
connections, events, and schedules under `root`.

## Storage and restart

File storage is a bundle under `<root>`:

- `meta.json`: defs, schedules, vars, connections, and the stream projection
  cursor.
- `events.json`: actor events and connection event queues.
- `records/<type>/<id>.json`: one record per actor.
- `actors/<type>/<id>.sqlite`: per-actor SQLite files.

`save` writes only actors marked dirty. A legacy `<root>/actors.json`
snapshot still loads when no bundle exists. Read APIs load persisted records
first. After a restart, define the same defs and behaviors, then call `load`,
`view`, `tick`, or a workflow method.

## Define an actor

`ActorDef` sets the actor type, initial state, vars, version, snapshot policy,
ephemeral mode, event list, and workflow flag. `ActorBehavior` holds handler
hooks for one actor type. Function hooks do not capture services, so use
`ActorCtx` helpers for replayable work.

```blood
let def: durable.actors.ActorDef = durable.actors.ActorDef {
    actor_type: "Order",
    initial_state: "new",
    events: ["approved"],
    ..durable.actors.ActorDef.default()
}
```

`ActorBehavior.actions(handler)` makes a standard action handler and fills
the other hooks with no-ops. `with_create_vars` and `with_event_handler` add
`createVars` and `onEvent`. You can also set any hook field directly:
`on_migrate`, `on_create`, `on_fork`, `create_vars`, `on_wake`, `on_sleep`,
`on_destroy`, `on_before_connect`, `on_connect`, `on_disconnect`, `on_event`,
`on_before_action_response`, `run`, and `on_workflow_error`.

## Keys and lookup

`get_or_create(rt, type, key, input, now_ms)` maps a key list to an actor id.
An empty key maps to `"default"`. A non-empty key hashes the type and key JSON
with `opaque_id`. The full key is stored on the record and in `ctx.key`.
`get` looks up an existing actor and returns `not_found` for a missing one.

Keys are durable. Callers can use one key part, such as `["tenant-a"]`, or a
compound key, such as `["tenant-a", "2026-12-29", "order-7"]`.

## Actions and concurrency

`ActorRef.action` runs an action and waits for a result. `ActorRef.dispatch`
starts an action and returns `CallInfo`. Action names are strings, including
dotted names such as `"users.add"`. Each call has a key, input hash, and
oplog entries.

`ActorRef.action` and `ActorRef.dispatch` run actions in parallel mode.
`ActorRuntime.dispatch` runs a registered behavior handler without a local
handler closure. When
an action waits on a timer, promise, or SQLite effect, the runtime parks it in
the record's waiting list and lets another action run. Direct
`ActorRuntime.call_action` calls pass `CallOptions.parallel()` for the same
mode; the default queues behind an active call. State changes before a wait are
saved. On resume the handler replays from the start with the saved replay
entries, and the runtime keeps state changes made by other actions during the
wait.

`CallOptions` adds an idempotency key, trigger flag, read-only cache with TTL,
schedule time, phantom id, concurrent flag, connection id, and scheduled fire
info. A repeated idempotency key returns the stored result without running the
handler again. A read-only call blocks state, vars, SQL, schedule, cron,
event, sleep, and destroy helpers with `READ_ONLY_SIDE_EFFECT`. A normal
mutation clears the actor's read-only cache.

## State and vars

`ctx.state` is the durable state string. Use JSON with your own struct when
state has fields. `ctx.set_state` changes it.

`ctx.vars` is a second durable JSON string for data created by `createVars`.
Use `ctx.set_vars` to change it. `sleep_actor` clears vars and runs `onSleep`.
The next action wakes the actor, runs `createVars` when vars are missing, and
runs `onWake`.

`ctx.retry_with` and `ctx.retry_about` store the attempt result and wake
deadline in the replay log. A restart resumes the retry from that deadline
instead of resetting the delay.

## Lifecycle hooks

Lifecycle hooks receive a mutable `ActorCtx` with the current key, state,
vars, and time:

1. `get_or_create` wakes a new actor: `onMigrate(is_new=true)`, then
   `onCreate` (or `onFork` for a fork), then `createVars`, then `onWake`.
2. `sleep_actor` runs `onSleep`, clears vars, and marks the actor asleep. The
   next action wakes it with `onMigrate(is_new=false)` and `onWake`.
3. `destroy_actor` runs `onDestroy`, removes the record, and removes the
   actor SQLite files.
4. `migrate_actor` sets a new revision and runs `onMigrate(is_new=false)`.

Hook state changes persist. `ActorRuntime.connect` runs `onBeforeConnect`, then
`onConnect`; an error from `onBeforeConnect` refuses the connection.

## Connections, events, and realtime

Open a connection with `ActorRuntime.connect(rt, type, id, conn_id, params,
now_ms)`. Close it with `disconnect`, which runs `onDisconnect`.

Inside an action, `ctx.broadcast(event, payload)` sends an event to every
connection on the actor. `ctx.send_event(conn_id, event, payload)` targets one
connection. The runtime stores emitted events in the actor event log and in
each target connection queue. `events_for(rt, conn_id)` reads a connection
queue. Connections and event queues persist in the actor snapshot. Disconnect
and destroy remove the connection event queue.

`deliver_connection_event(rt, conn_id, event, payload, now_ms, handler)` sends
a client event to the actor. When the behavior has `on_event`, the hook runs
and updates state. Otherwise the runtime calls the `"onEvent"` action with
JSON `ConnectionEventMsg`. The actor def's `events` list controls which event
names are accepted.

For SSE, long-poll, WebSocket, and large append-only logs, use
`durable.stream` alongside actor events.

## Schedules and cron

`ctx.schedule_after(ms, action, input)` and `ctx.schedule_at(timestamp_ms,
action, input)` schedule a one-shot action. `ctx.scheduled_fire` carries a
`ScheduledFireInfo` when a schedule fires. Both helpers return `""` when
active schedules reach `ActorOptions.max_schedules`, and the runtime ignores
extra pending schedules at that cap.

`ActorRuntime.cron_every` binds a fixed interval job at least 5 seconds long.
`cron_set` accepts a five-field UTC cron expression. `cron_list`, `cron_get`,
`cron_delete`, and `cron_history` manage and inspect jobs. `ActorRuntime.tick`
drives timers, one-shot schedules, due workflows, and due cron jobs. Each cron
run records status, output, and error in history. `cron_set` accepts a timezone
name and shifts the cron fields to UTC. Cron runs take a lease
(`CRON_DEFAULT_LEASE_MS`, 60000 ms), so two hosts do not fire the same tick
twice. A host must call `tick`; library calls never read a wall clock.

Cron and schedule call keys include the firing time, so replaying the same tick
is idempotent.

## SQLite

Each actor can open its own SQLite database at
`<root>/actors/<type>/<id>.sqlite`. `durable.actors` exposes:
`actor_exec`, `actor_exec_script`, `actor_migrate`, `actor_query`,
`actor_query_as`, `actor_scalar_i64`, `actor_scalar_text`, and
`actor_sql_check`.

Inside actions, `ctx.db_exec`, `db_exec_script`, `db_migrate`, `db_query`,
`db_scalar_i64`, and `db_scalar_text` record SQL effects. The handler does not
need database capabilities. The runtime runs each pending SQL effect once,
records the result in the oplog, and resumes the handler. A replay returns the
recorded result and does not run the statement again.

Inside workflows, `WorkflowContext` has the same SQL helpers and records them
in workflow effects. `ActorCtx.db_transaction(script)` wraps statements in one
transaction; `actor_transaction(root, type, id, script)` does the same for a
direct call.

`ActorSystem.fork` copies record state and vars at once and writes a `.fork`
marker. The first database use copies the source SQLite database and its WAL
and SHM files, then removes the marker. The fork and source then change
independently.

## Workflows

Set `workflow: true` on an actor def and supply `behavior.run` to run a Rivet
workflow in the same actor. The workflow shares the actor key, SQLite file,
actions, events, schedules, state, and vars. Read the
[Durable workflows guide](durable-workflows.md).

## HTTP request handlers

`durable.host` provides an in-process HTTP host on `http.Exchange` with routes
for actor calls, views, history, promises, webhooks, workflow start/resume/
history/inspect/signal/cancel, queue send, fork, delete, tick, agent sessions,
legacy agent runs, and streams. The host is a seam around the library runtime;
it does not run a control plane. `HostExchange` calls `ActorHost.tick` on
actor and session routes, drives due workflows, and projects actor events into
actor-scoped streams. `ActorHost.New` needs a `HostWorkflowHandler` layer
(`HostWorkflowHandler.Empty` when no workflow actors are registered) and a
`ToolExecutor` layer; `ToolExecutor.Empty` covers chat-only agents. See the
[host services guide](host-services.md) for session routes, steering, child
sessions, and stream projection. Bind your own server for custom routes, TLS,
CORS, or tenant policy.

Rivet's hosted features such as JWT issuance, per-actor permissions, a network
actor mesh, a dashboard, and autoscaling workers stay outside this library.

## Legacy core API

`ActorSystem.call`, `ActorSystem.register`, `ActorSystem.action`, and
`ActorSystem.send` remain for compatibility and for code that uses the low
level replay log directly. That API processes one call at a time in FIFO
order and takes the handler closure on each call. New code should use
`ActorRuntime`, which adds keys, lifecycle hooks, parallel actions,
connections, cron, SQLite effects, and workflows.

## Testing

```sh
blood test durable.actors
blood run examples_rivet_live.main
```

`rivet_tests.blood` covers keys, lifecycle order, parallel actions, state at
waits, read-only guards, cache invalidation, durable retry, SQLite effects,
lazy fork copies, transactions, dispatch, workflow signals and waits, queues,
join/race/scoped loops, step retries/backoff/timeouts, rollback compensation,
progress events, inspection, events, schedules, cron leases and timezones,
bundle saves, legacy snapshot load, and restarts. `actors_tests.blood` and `verify_tests.blood` cover the legacy core
and its state machine model. The live example runs a file-backed runtime
through keys, cron, connections, workflow SQL, sleep, signal, two restarts,
bundle files, lazy fork, transaction, and read-only cache.

## Limits

- State is a string. Use JSON or per-actor SQLite for typed data.
- Time is passed as `now_ms`. A host or scheduler must call `tick`.
- Handlers replay from the start at waits and durable effects. Use steps or
  idempotent SQL effects for external work. Actor SQL effects record once;
  workflow SQL saves a pending effect before running and is at least once
  across crashes.
- Idempotency stamps and completed calls are bounded (2048 completed calls,
  64 session request stamps). Actor events cap at 4096, connection events at
  4096, cache entries at 256, stored oplog entries at 2048, and cron history
  at 100. Pending workflow signals cap at 256, workflow effects at 4096,
  replay steps at 8192, queue messages at 4096 with 1 MiB per message,
  checkpoints at 256, branches at 64, and loop iterations at 1000000.
  Connections cap at 1024 and terminal schedule records at 256. Older entries
  drop first. Disconnect drops the connection event queue; destroy also drops
  the actor event bucket.
- `ActorOptions` enforces four limits: `max_schedules`, `max_queue_size`,
  `max_queue_message_size`, and `parallel_actions`. Schedule helpers and the
  runtime enforce `max_schedules` for active schedules.
- Promise URLs are local strings. `durable.host` serves webhook completion.
- There is no WASM sandbox, per-actor permission system, network actor mesh,
  or hosted control plane.
