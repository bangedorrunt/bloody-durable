# Durable actors guide

`durable.actors` is the main model in this repository: durable actors with
call verbs on the pure-Blood stack. The API follows Golem actors and Rivet
call verbs. Time is passed in as `now_ms`, storage is in memory or file-backed,
and handlers are plain Blood functions. The package uses only `std.sys.Fs`
for optional persistence.

Start with the [golden-path example](../../examples/golden_path/README.md) for
one actor with typed JSON state, a durable step, two restarts, and an approval
promise. For compatibility, see [Golem mapping](golem-mapping.md) and
[Rivet mapping](rivet-mapping.md). The surface status lives in
[`parity/contract.json`](../../parity/contract.json).

## Actor quick start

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

provide { std.sys.MemFs } {
    let sys: durable.actors.ActorSystem = durable.actors.ActorSystem.new_memory()
    durable.actors.ActorSystem.register(
        mut sys, durable.actors.ActorDef.new("Counter", "0"))?
    let result: durable.actors.ActorCallResult = durable.actors.ActorSystem.call(
        mut sys, "Counter", "tea", "add", "40", 1000u64,
        durable.actors.CallOptions.default(), counter)?
}
```

Call and actor methods need `std.sys.Fs`. Use `provide { std.sys.MemFs }` in
tests and `std.sys.Fs` in a normal program. For persistent actors, use
`ActorSystem.new_file(root)`.

State is one string. Store JSON with `std.json.encode` and read it with
`std.json.decode<T>` using your own struct; the golden-path example does this
with `OrderState`.

## Model

An actor has a type definition (`ActorDef`) and an id. Each actor runs one call
at a time; later calls wait in a FIFO queue. A call runs a handler:

```blood
fn handler(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    let cur: u64 = parse_u64(ctx.state.clone(), 0u64)
    let by: u64 = parse_u64(ctx.input.clone(), 0u64)
    ctx.set_state("${cur + by}")
    .Ok(ctx.state.clone())
}
```

`ActorDef` fields include `actor_type`, `version`, `initial_state`,
`ephemeral`, `snapshot_every`, `snapshot_every_ms`, `custom_snapshot`,
`max_attempts`, `mount`, and `webhook`. `ActorDef.new(actor_type, state)` sets
the first two fields and uses the defaults for the rest. `max_attempts`
defaults to 3.

Handlers read `ctx.method`, `ctx.input`, `ctx.state`, `ctx.now_ms`,
`ctx.attempt`, `ctx.revision`, and the call metadata. They can update state
with `set_state`, run recorded work with `host_call` / `durable_step`, wait
with `sleep` or `await_promise`, and run retry policies with `retry_with` /
`retry_about`.

## Call verbs

| Verb | Function | Shape |
| --- | --- | --- |
| Call | `ActorSystem.call` | Run now or queue; returns `ActorCallResult` |
| Action | `ActorSystem.action` | Alias for `call` |
| Send | `ActorSystem.send` | Trigger and return `CallInfo` |
| Schedule | `ActorSystem.schedule_call` | One-shot or recurring call at explicit time |
| Cancel | `ActorSystem.cancel_call`, `cancel_schedule` | Cancel a queued call or schedule |
| Drive | `ActorSystem.tick`, `drain`, `resume`, `recover` | Advance waits, schedules, and queues |

`CallOptions` adds an idempotency key, trigger flag, read-only mode and TTL,
scheduled time, phantom id, and cache skip:

| Option | Builder or field | Behavior |
| --- | --- | --- |
| Idempotency key | `CallOptions.with_key(key)` | Repeat calls return the stored first result without running the handler again. |
| Trigger | `CallOptions.trigger()` | Run as a triggered call; `ActorCallResult.status == "triggered"`. |
| Read-only | `CallOptions.read_only(ttl_ms)` | Cache output; clear the cache on a write; block the actor on a side effect attempt. |
| Schedule | `schedule_at_ms` | Delay the call until `now_ms` reaches the time. |
| Cache skip | `skip_cache` | Ignore a cached read-only result for this call. |

For a read-only call:

```blood
let ro: durable.actors.CallOptions = durable.actors.CallOptions.read_only(.None)
let a: durable.actors.ActorCallResult = durable.actors.ActorSystem.call(
    mut sys, "Counter", "tea", "get", "", 1002u64, ro.clone(), counter)?
let b: durable.actors.ActorCallResult = durable.actors.ActorSystem.call(
    mut sys, "Counter", "tea", "get", "", 1003u64, ro, counter)?
```

`a.cached` is false and `b.cached` is true. A write clears the cache. If a
read-only handler calls `set_state` or another side effect, the call returns
`read_only_side_effect` and the actor enters the blocked state. Call
`ActorSystem.revert` to clear the block and restore the last good state.

While a call waits or is active, later calls return `queued == true` and wait
in FIFO order. Cancel a queued call with `ActorSystem.cancel_call`. `drain`
runs the active call to completion and then drains the queue in order.
`ephemeral` actors reset to `initial_state` for every call.

## Handler API

| Method or field | Behavior |
| --- | --- |
| `ctx.state` | Current actor state string. |
| `ctx.input`, `ctx.method` | Call input and method name. |
| `ctx.set_state(state)` | Set state for this call. |
| `ctx.idempotency_key()` | Current call key or idempotency key. |
| `ctx.has_host_result(name)` | True when the replay log has a host entry with this name. |
| `ctx.host_call(name, input, f)` | Run and record a host call. Replay returns the recorded result. |
| `ctx.durable_step(name, effect, input, f)` | Run and record a named durable step with an effect label. |
| `ctx.new_promise(name)` | Create or reuse a promise and return a `WebhookHandle { id, name, url }`. |
| `ctx.await_promise(promise_id)` | Park until the promise is complete, then return its body. |
| `ctx.await_promise_until(promise_id, until_ms)` | Park until the promise completes or the deadline passes; returns `Option<str>`. |
| `ctx.sleep(until_ms)`, `sleep_ms(delta_ms)` | Park until an absolute time or a delay. |
| `ctx.retry_with(name, input, policy, f)` | Run attempts with a `RetryPolicy`; returns `RetryOutcome`. |
| `ctx.retry_about(name, input, policy, about_fn, f)` | Retry with request or response facts for conditions. |

## Replay and durable steps

```blood
fn lookup(input: str) -> Result<str, durable.actors.ActorError> {
    .Ok("value:${input}")
}

fn remember(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    let value: str = ctx.durable_step(
        "lookup", "ReadRemote", ctx.input.clone(), lookup)?
    ctx.set_state(value.clone())
    ctx.sleep(5000u64)?
    .Ok(value)
}
```

`durable_step` and `host_call` append entries to the actor oplog and return
them from the log on replay. A changed name, effect, or input returns
`bad_value`. `sleep` suspends the call; `tick` at or after 5000 resumes it,
replays the step, and finishes without calling `lookup` again.

Each completed `host_call` or `durable_step` is a save point. After it runs,
the runtime suspends with `wait_kind == "step"`, persists the active invocation,
and resumes by replay until the handler returns. `ActorSystem.recover` resumes
saved step pauses after a restart. An effect that was in flight when a crash
happened has no saved result yet, so it repeats on recovery. Write remote
effects with an idempotency key so a repeated attempt is safe.

## Waits and promises

`sleep(until_ms)` and `sleep_ms(delta)` suspend until the timer is due.
`new_promise(name)` returns a `WebhookHandle` with a deterministic id and URL.
`await_promise` suspends until `complete_promise` or `deliver_webhook` supplies
a body; `await_promise_until` adds a deadline and returns `None` after it.

```blood
fn pay(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    let hook: durable.actors.WebhookHandle = ctx.new_promise("payment")?
    let body: str = ctx.await_promise(hook.id.clone())?
    ctx.set_state(body.clone())
    .Ok(body)
}
```

The runtime resumes calls through `tick`, `resume`, or `drain`.
`durable.host.HostExchange` serves `POST /webhooks/{name}/{promise_id}` and
calls `deliver_webhook` with the body, then resumes the waiting actor. You can
also bind your own server to `deliver_webhook`, or use `complete_promise` as
the direct in-process completion path. `promises_for` and `promise_status`
inspect promise records.

## Schedules

`ActorSystem.schedule_call` takes `actor_type`, `actor_id`, `method`, `input`,
`at_ms`, an optional `interval_ms`, an optional key, and `now_ms`. It returns a
`ScheduledCall`. `ActorSystem.tick` fires due schedules and due timers and
returns the `ActorCallResult` values.

```blood
let sched: durable.actors.ScheduledCall = durable.actors.ActorSystem.schedule_call(
    mut sys, "Counter", "tea", "add", "1", 2000u64, .Some(1000u64), .Some("repeat"), 0u64)?
let fired: Vec<durable.actors.ActorCallResult> = durable.actors.ActorSystem.tick(
    mut sys, 3000u64, counter)?
let cancelled: bool = durable.actors.ActorSystem.cancel_schedule(mut sys, "repeat")?
```

Recurring schedules use the firing time in the call key. A repeated tick for
the same time is idempotent. For cron expressions, use the pure planner in
`durable.execution` and call the actor from the scheduler loop.

## Snapshots, updates, and forks

- `ActorDef.snapshot_every` snapshots after a call count;
  `snapshot_every_ms` snapshots after a time interval.
- `snapshot_now` stores state explicitly; `restore_snapshot` sets it.
- `update_actor` updates the version by snapshot or metadata.
- `update_actor_replay` rebuilds state from completed calls under a handler;
  it restores the old record when replay fails or suspends.
- `revert` clears the blocked state and restores the last good state.
- `fork` copies an idle or waiting record to a new id with completed calls,
  queue, and cache cleared.

```blood
let fork: durable.actors.ActorFork = durable.actors.ActorSystem.fork(
    mut sys, "Counter", "tea", "tea-copy", 1004u64)?
let saved: str = durable.actors.ActorSystem.snapshot_now(
    mut sys, "Counter", "tea", 1005u64)?
```

A fork keeps its own state after copying. Changing the copy does not change
the source. `fork` marks the copy as a phantom; pass `CallOptions { phantom_id:
.Some(fork.phantom_id), ..CallOptions.default() }` to route a call to the fork
record while keeping the source id in the call metadata. An unknown phantom id
returns `not_found`.

## Retries

`retry.blood` defines pure schedules and conditions; `ActorCtx.retry_with`
runs them against a closure that returns `AttemptResult`.

```blood
fn send_once(input: str, attempt: u64) -> Result<durable.actors.AttemptResult, durable.actors.ActorError> {
    if attempt >= 3u64 {
        .Ok(durable.actors.AttemptResult.ok("sent"))
    } else {
        .Ok(durable.actors.AttemptResult.fail("busy"))
    }
}

fn send(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    let policy: durable.actors.RetryPolicy = durable.actors.Retry.exponential(100u64, 2000u64).max(5u64)
    let out: durable.actors.RetryOutcome = ctx.retry_with("send", "3", policy, send_once)?
    match out {
        .Succeeded { value, attempts } => .Ok("${value}:${attempts}"),
        .GaveUp { error, attempts } => .Ok("gave_up:${error}:${attempts}"),
        .BadPolicy { reason, attempts } => .Ok("bad:${reason}:${attempts}"),
    }
}
```

Schedules are `Retry.never`, `Retry.immediate`, `Retry.every(ms)`,
`Retry.exponential(base_ms, factor_milli)`, and
`Retry.fibonacci(first_ms, second_ms)`. Modifiers are `max`, `within`,
`clamp`, `add_delay`, `jitter`, and `only`; combinators are `then`, `either`,
and `both`. Conditions use `RetryWhen` and `RetryRule`.

`schema.blood` validates refined inputs such as integer ranges, string length,
choices, prefixes, and suffixes:

```blood
let pieces: durable.actors.Refined = durable.actors.Refined.uint_range(1u64, 100u64)
let ok: Result<(), durable.actors.ActorError> = durable.actors.Refined.validate(
    pieces, std.json.Value.from_u64(42u64))
```

## Read and inspect

| Method | Purpose |
| --- | --- |
| `ActorSystem.create` | Create an actor record from a registered definition. |
| `ActorSystem.view` | Read type, id, revision, state, calls, status, blocked flag, queue length, active key, snapshots, and fork parent. |
| `ActorSystem.state_of` | Read only the state string. |
| `ActorSystem.list` | List actors of one type. |
| `ActorSystem.history` | Read the oplog, completed calls, and snapshot count. |
| `ActorSystem.pending_call` | Find a queued or completed call by key. |
| `ActorSystem.promises_for`, `promise_status` | Inspect promise records. |
| `ActorSystem.delete` | Delete an actor record. |
| `ActorSystem.recover` | Resume ready actors from a file-backed system. |

View and history calls are pure. Mutating calls need `std.sys.Fs`.

## Persistence

`ActorSystem.new_memory()` keeps all records in memory.
`ActorSystem.new_file(root)` writes one JSON snapshot to
`<root>/actors.json`. Loading restores definitions, actor records, promises,
and schedules, including waiting invocations.

```blood
let sys: durable.actors.ActorSystem = durable.actors.ActorSystem.new_file("/var/lib/app/actors".clone())
```

## Limits and gaps

- Each completed host call or durable step is a save point: the runtime
  suspends, persists and replays until the handler returns. An effect in
  flight when a crash happens repeats on recovery.
- Promise URLs are deterministic strings. `durable.host.HostExchange` serves
  webhook completion and resumes waiting actors; the package itself has no
  HTTP server.
- Fork copies records to a new id and routes calls that pass
  `CallOptions.phantom_id` to the fork record.
- State is one JSON string in `actors.json`. `durable.sql` gives each actor
  its own SQLite database at `<root>/actors/<type>/<id>.sqlite` with journaled
  `step_exec` / `step_query` helpers. There is no custom snapshot trait.
- `durable.host` adds a host layer with actor call, view, history, promise
  and webhook routes, optional bearer-token auth, journaled agent turns, and
  LLM helpers. `durable.stream.ws_serve` adds a WebSocket bridge, and
  `durable.deploy` runs a config-driven server from `golem.yaml`.
  OpenAPI, JWT issuance, per-actor policies, custom CORS policy, a hosted
  control plane, and an agent sandbox are not included.

## Testing

```sh
blood test durable.actors
```

The package has 27 tests: 18 behavior tests and 9 verify tests. The verify
suite runs the exhaustive `ActorSpec` lifecycle model with a conformance SUT
over the real `ActorSystem`, six planted-bug mutation gates, broken-SUT
checks, and six property tests for call/idempotency, FIFO queue/cancel drain
order, retry schedules and budgets, handler retry traces, refined schema
bounds, and schedule tick/cancel counts.

See [`durable/actors/README.md`](../../durable/actors/README.md) and
[`verification/README.md`](../../verification/README.md) for the external
Stately actor lifecycle model.
