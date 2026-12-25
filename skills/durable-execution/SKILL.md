---
name: durable-execution
description: Builds and reviews durable runs, leases, retries, parks, signals, cron planning, journals, and crash recovery with the bloody-durable durable.execution package. Use when a task involves RunCtx, execute_run, tick, recover, generation fences, backoff, or journaled effects.
---

# durable.execution

## Overview

`durable.execution` provides the durable primitives under workflows: run
phases, leases and generation fences, retries with backoff, parks and latched
signals, 5-field cron planning, a journaled effect log, crash recovery, and
the `RunCtx` runtime.

Read the full guide at
[`docs/guides/durable-execution.md`](../../docs/guides/durable-execution.md)
and the package reference at
[`durable/execution/README.md`](../../durable/execution/README.md).

## When to use

- A background job that must survive retries, crashes, or lease expiry.
- Custom workers that need claim/heartbeat/settle fencing.
- Parks, latched signals, or `await_signal`.
- Cron parsing and tick planning.
- Journaled effects with replay divergence detection.
- Startup recovery with `recover` or due-wake ticks with `tick`.

**Do NOT use when:**

- You want named workflows, registry dispatch, saga compensation, or workflow
  history; use `durable.workflow`.
- You only need an append-only log or SSE; use `durable.stream`.

## Workflow

### 1. Write a handler

Handlers are plain Blood functions `fn(mut RunCtx) -> Result<str, str>`:

```blood
fn step_upper(input: str) -> Result<str, str> {
    .Ok("${input}!")
}

fn handler(mut ctx: durable.execution.RunCtx) -> Result<str, str> {
    let a: str = ctx.step("greet", "hello", step_upper)?
    let b: str = ctx.step("shout", a.clone(), step_upper)?
    .Ok("${a}|${b}")
}
```

`ctx.step` records a journaled effect keyed by `(run_key, name)`. Replays
return the recorded output without calling the effect again; changed input is
rejected as replay divergence. Use `ctx.step_retry` for retries within one
attempt, `ctx.park(until_ms)` for a durable wait, `ctx.await_signal(name,
until_ms)` for a signal wait, and `ctx.set_state(state)` for persisted state.

### 2. Run it

```blood
let e: durable.execution.Engine = durable.execution.Engine.new_memory()
let opts: durable.execution.StartOptions = durable.execution.StartOptions.default()
let policy: durable.execution.BackoffPolicy = .Fixed { delay_ms: 100u64 }
let rep: durable.execution.RunReport = durable.execution.execute_run(
    mut e, "run-1".clone(), 1000u64, opts, policy, handler)?
```

Use `Engine.new_file(root)` for persistence. `execute_run` starts or
re-attaches, claims, replays, and returns a `RunReport`. A parked run returns
`outcome == "parked"` and `until_ms`; call `execute_run` again at/after that
time or after a signal.

### 3. Drive parks, signals, and recovery

```blood
let _ = durable.execution.Engine.signal(
    mut e, "demo/approval".clone(), "approve".clone(), "yes".clone(), 1100u64)?
let resumed: durable.execution.RunReport = durable.execution.execute_run(
    mut e, "demo/approval".clone(), 1100u64, opts.clone(), policy, approval)?
```

- `tick(e, now_ms, opts, policy, handler)` drives due wakes.
- `recover(e, now_ms, opts, policy, handler)` re-drives runs left `Running`
  and drains due wakes; expired leases are reclaimed by
  `claim_checked`/`expire_lease`, and unknown runs require `reconcile`.
- `Engine.drain_due` returns due wake intents in `(until_ms, key,
  park_generation)` order.

### 4. Use engine-level fencing for custom workers

| Method | Purpose |
| --- | --- |
| `Engine.start` / `start_with` / `start_guarded` | Start or re-attach; guarded checks input digest |
| `Engine.claim` / `claim_checked` | Claim with expected generation and lease deadline |
| `Engine.heartbeat` | Extend a lease without moving the generation fence |
| `Engine.settle` / `settle_checked` | Settle guarded by generation |
| `Engine.expire_lease` / `reconcile` | Expire overdue leases or resolve `Unknown` |
| `Engine.park_until` / `wake` / `wake_checked` | Park and wake runs |
| `Engine.cancel` / `cancel_children` | Cancel a run or child set |
| `Engine.continue_as_new` | Roll over to a new run key |
| `Engine.query` / `get_run` / `get_park` | Inspect run state |

Stale generations and leases are rejected rather than mutating the run. The
engine is single-writer per instance; the generation fence protects
cross-process writers.

### 5. Plan cron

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

Use `plan_cron_tick` with `.Latest` or `.Skip { grace_ms }`, and `fire_key`
for deterministic run keys. The scheduler owns the loop and `last_fired_ms`.

### 6. Test

Run `blood test durable.execution`. Cover replay (effect not called again),
park/resume, signal wakeups, retry exhaustion, lease fencing, and recovery.

## Checklist

- [ ] Time is passed in as `now_ms`; no wall-clock reads.
- [ ] Side effects go through `ctx.step` / `run_effect`.
- [ ] Parks are resumed at/after `until_ms` or after a signal.
- [ ] Custom workers use claim/heartbeat/settle with generation checks.
- [ ] File-backed engines use `recover` at startup.
- [ ] `blood test durable.execution` passes.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Calling an effect directly on retry | Use `ctx.step` / `run_effect` so replay returns the recorded result |
| Reusing a stale generation | Re-claim and use the new generation; stale fences are rejected |
| Expecting `heartbeat` to move the fence | Heartbeat extends the lease only |
| Forgetting to resume parked runs | Call `execute_run` again or drive `tick`/`recover` |
| Treating cron as a background thread | Cron is pure planning; your scheduler drives runs |
| Assuming cross-process locking | Engine is single-writer; use generation fences for stale writers |
