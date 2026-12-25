# Durable execution

`durable.execution` provides the durable primitives underneath workflows:
run phases, leases and generation fences, retries with backoff, parks and
latched signals, 5-field cron planning, a journaled effect log with crash
recovery, and a `RunCtx` runtime.

Use it directly when you want a durable job handler without the workflow
definition/registry layer. Use `durable.workflow` when you want named
workflows, replayable `WfCtx` steps, saga compensation, and history.

## Quick start

```blood
fn step_upper(input: str) -> Result<str, str> {
    .Ok("${input}!")
}

fn handler(mut ctx: durable.execution.RunCtx) -> Result<str, str> {
    let a: str = ctx.step("greet", "hello", step_upper)?
    let b: str = ctx.step("shout", a.clone(), step_upper)?
    .Ok("${a}|${b}")
}

let e: durable.execution.Engine = durable.execution.Engine.new_memory()
let opts: durable.execution.StartOptions = durable.execution.StartOptions.default()
let policy: durable.execution.BackoffPolicy = .Fixed { delay_ms: 100u64 }
let rep: durable.execution.RunReport = durable.execution.execute_run(
    mut e,
    "run-1".clone(),
    1000u64,
    opts,
    policy,
    handler,
)?
```

`execute_run` starts or re-attaches to the run, claims it, replays recorded
effects, and returns a `RunReport`. A completed run returns its recorded
output without re-running the handler. A run that parks returns
`outcome == "parked"` and an `until_ms`; call `execute_run` again at or after
that time, or after a signal arrives, to resume.

For persistence, use a directory instead of memory:

```blood
let e: durable.execution.Engine = durable.execution.Engine.new_file("/var/lib/app/runs".clone())
```

## RunCtx

`RunCtx` is the handler-facing API. Handlers are plain Blood functions
`fn(mut RunCtx) -> Result<str, str>`.

| Method | Behavior |
| --- | --- |
| `ctx.step(name, input, f)` | Run `f(input)` as a journaled effect keyed by `(run_key, name)`. Replays recorded output without calling `f` again; rejects input divergence. |
| `ctx.step_retry(name, input, max_attempts, f)` | Retry `f` within one attempt, then record the final outcome. |
| `ctx.park(until_ms)` | Park the run until `until_ms`; returns `true` when parked. |
| `ctx.signal(name)` | Read a latched signal payload if present. |
| `ctx.await_signal(name, until_ms)` | Park until the named signal arrives or `until_ms`; returns the payload or `.None`. |
| `ctx.set_state(state)` | Persist workflow/run state across retries. |

`run_effect(e, run_key, step, input, now_ms, f)` is the lower-level journaled
effect helper if you are driving the engine directly.

## Parks and signals

A handler can wait for a deadline or an external signal:

```blood
fn approval(mut ctx: durable.execution.RunCtx) -> Result<str, str> {
    let a: str = ctx.step("prep", "order", step_upper)?
    match ctx.await_signal("approve", 5000u64) {
        .Some(v) => .Ok("${a}:${v}"),
        .None => .Ok("waiting"),
    }
}
```

Drive it in two passes:

```blood
let parked: durable.execution.RunReport = durable.execution.execute_run(
    mut e, "demo/approval".clone(), 1000u64, opts.clone(), policy, approval)?

let _ = durable.execution.Engine.signal(
    mut e, "demo/approval".clone(), "approve".clone(), "yes".clone(), 1100u64)?

let resumed: durable.execution.RunReport = durable.execution.execute_run(
    mut e, "demo/approval".clone(), 1100u64, opts.clone(), policy, approval)?
```

Signals are latched and deduplicated by signal id. `Engine.take_signals`
consumes pending signals; `Engine.pending_signals` lists them. Cancelling a
run clears pending signals.

## Retries and backoff

`BackoffPolicy` supports `Fixed { delay_ms }` and
`Exponential { base_ms, factor, cap_ms }` with a cap. A factor below 2 is
flat; factor 2 doubles each attempt. `plan_retry` exhausts exactly past the
attempt budget. `step_retry` retries within a single attempt and records the
final outcome; `execute_run` uses the policy when a run attempt fails and the
attempt budget remains.

```blood
let policy: durable.execution.BackoffPolicy = .Exponential {
    base_ms: 100u64,
    factor: 2u64,
    cap_ms: 30000u64,
}
```

## Engine-level leases and fences

The engine exposes the coordination primitives directly for custom workers:

| Method | Purpose |
| --- | --- |
| `Engine.start` / `Engine.start_with` | Create or re-attach to a run with `StartOptions` |
| `Engine.start_guarded` | Start only if the input digest matches |
| `Engine.claim` / `Engine.claim_checked` | Claim a run with expected generation and lease deadline |
| `Engine.heartbeat` | Extend a lease without moving the generation fence |
| `Engine.settle` / `Engine.settle_checked` | Settle a claimed run guarded by generation |
| `Engine.expire_lease` | Expire an overdue lease |
| `Engine.reconcile` | Resolve an `Unknown` run to a terminal outcome |
| `Engine.park_until` / `Engine.wake` / `Engine.wake_checked` | Park and wake runs |
| `Engine.cancel` | Cancel a run and clear pending signals |
| `Engine.drain_due` | Drain due wakes in `(until_ms, key, park_generation)` order |
| `Engine.continue_as_new` | Roll a run over to a new key |
| `Engine.cancel_children` | Cancel a set of child runs |
| `Engine.query` | Read run status |

A stale generation or lease is rejected rather than mutating the run. The
engine is single-writer per instance; cross-process coordination is the
caller's job, and the generation fence rejects stale writers.

## Journal and recovery

The journal stores run rows, effects, and an append-only event log. The
in-memory journal keeps all events. File-backed journals persist an atomic
snapshot and mirror every event into a per-run `durable.stream` journal stream
at `runs/<blake3(key)>/journal`, so a fresh process can recover from either
the snapshot or the stream log.

Useful inspection methods:

- `Engine.events_for(e, key)` — event log for a run.
- `Engine.effects_for(e, run_key)` — recorded effects for a run.
- `Engine.runs_snapshot(e)` — all run rows.
- `Engine.get_run(e, key)` / `Engine.get_park(e, key)` — current row/park.
- `Journal.recover_from_streams` — rebuild from journal streams.

`recover` re-drives runs left `Running` by a crashed worker and drains due
wakes. Expired leases are reclaimed by `claim_checked` or `expire_lease`;
unknown runs require `reconcile`:

```blood
let reports: Vec<durable.execution.RunReport> = durable.execution.recover(
    mut e, now_ms, opts, policy, handler)?
```

`tick` drives only due wakes:

```blood
let due: Vec<durable.execution.RunReport> = durable.execution.tick(
    mut e, now_ms, opts, policy, handler)?
```

Recovery is intended for startup or periodic maintenance, not hot-path reads.

## Cron

Cron expressions are 5-field UTC schedules:
`minute hour day-of-month month day-of-week`. Lists, ranges, steps, and month
or weekday names are accepted. Numeric day-of-week `0` and `7` are both
Sunday; when both day-of-month and day-of-week are restricted, either may
match (vixie OR rule).

```blood
match durable.execution.parse_cron("*/15 9-17 * * MON-FRI") {
    .Ok(schedule) => {
        match durable.execution.next_after_ms(schedule, 1700000000000u64) {
            .Some(t) => {
                std.sys.Stdio.eprintln("next cron tick: ${t}")
            },
            .None => {
                std.sys.Stdio.eprintln("no cron tick")
            },
        }
    },
    .Err(err) => {
        std.sys.Stdio.eprintln("cron error: ${err}")
    },
}
```

Planning helpers:

- `next_after_ms(schedule, from_ms)` — next tick strictly after `from_ms`.
- `latest_at_or_before_ms(schedule, last_ms, now_ms)` — latest missed tick.
- `plan_cron_tick(name, schedule, policy, last_fired_ms, now_ms)` — unified
  planner with `.Latest` or `.Skip { grace_ms }`.
- `fire_key(name, tick_ms)`, `child_key(parent, step, attempt)`, and
  `step_key(run_key, step)` — deterministic key helpers.

A scheduler loop typically computes the next tick, calls `plan_cron_tick`,
starts a run keyed by `fire_key`, and records `last_fired_ms` in its own
state.

## Saga, joins, and rollover

- **Saga planning**: `plan_saga_rollback` plans LIFO compensation over
  completed steps; compensation keys are idempotent.
- **Joins**: `plan_join` is fail-fast over child statuses.
- **Rollover**: `Engine.continue_as_new` starts a new run key from a claimed
  generation.
- **Guarded starts**: `Engine.start_guarded` checks an input digest before
  starting.
- **Children**: `Engine.cancel_children` cancels a set of child runs.

`durable.workflow` drives actual compensation calls through
`run_workflow_saga`; `durable.execution` provides the planning and journaling.

## Limits and notes

- Time is always passed in as `now_ms`; the engine never reads the wall clock.
- `Engine` is single-writer per instance. Use the generation fence for
  cross-process safety.
- The in-memory journal keeps all events; file-backed journals snapshot and
  append to per-run streams.
- `recover_from_streams` sorts events by `seq`; recovery is for startup, not
  hot-path reads.
- Saga compensation is planned and journaled here; the workflow layer drives
  the calls.

## Testing

```sh
blood test durable.execution
```

The suite covers engine behavior, runtime replay/retry/park/recover behavior,
cron parsing and planning, pure state transitions, `pkg/verify` models
(`FenceSpec`, `ParkSpec`, `EffectSpec`), mutation gates, and property tests.
See [`durable/execution/README.md`](../../durable/execution/README.md).
