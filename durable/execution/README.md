# durable.execution

Durable execution primitives in pure Blood: runs, leases, generation fences,
retries with backoff, parks and signals, cron planning, a journaled effect log
with crash recovery, and a journaled-effect runtime.

Built on `durable.stream` (journal streams and the file store) and Blood's
standard library. No Rust, C, or FFI.

Full guide: [`docs/guides/durable-execution.md`](../../docs/guides/durable-execution.md).
Upstream guides: [Rivet mapping](../../docs/guides/rivet-mapping.md),
[Golem mapping](../../docs/guides/golem-mapping.md), and
[upstream docs parity](../../docs/guides/upstream-parity.md).
Agent skill: [`skills/durable-execution/SKILL.md`](../../skills/durable-execution/SKILL.md).

## What it does

- **Runs and phases**: `Pending → Running → Parked → Running → Settled /
  Failed / Cancelled / Unknown`, with an 18-edge golden transition table
  (`state.blood`) and typed rejections for every illegal move.
- **Leases and fences**: claim with expected generation, heartbeat that
  extends the lease without moving the fence, settle/expire/reconcile guarded
  by generation, stale-fence rejection, and `Unknown` for uncertain outcomes.
- **Retries and backoff**: fixed and exponential policies with a cap (factor
  below 2 is flat; factor 2 doubles);
  `plan_retry` exhausts exactly past the attempt budget; `step_retry` retries
  within one attempt and records the final outcome.
- **Parks and signals**: `park_until` with a wait ceiling and overdue resume,
  `due_wakes` ordered by `(until, key, park generation)`, latched signals with
  dedupe, `await_signal` parking, and cancel clearing pending signals.
- **Cron**: 5-field parser (`minute hour day-of-month month day-of-week`,
  ranges, lists, steps, names), `next_after_ms`, `latest_at_or_before_ms`,
  latest/skip policies, and deterministic `fire_key` / `child_key` /
  `step_key` helpers.
- **Journal**: rows, effects and an append-only event log; file-backed
  journals persist an atomic snapshot and mirror every event into a
  `durable.stream` journal stream (`runs/<blake3(key)>/journal`), so a fresh
  process recovers from either the snapshot or the stream log.
- **Idempotent effects**: `run_effect` replays recorded outcomes without
  calling the effect again, rejects replay divergence on changed input,
  replays recorded failures as failures, and records each effect once.
- **Runtime**: `RunCtx` (`step`, `step_retry`, `park`, `signal`,
  `await_signal`, `set_state`), `execute_run`, `tick` (due wakes), `recover`
  (re-drives Running runs and drains due wakes; expired leases are reclaimed by
  `claim_checked`/`expire_lease`, and unknown runs require `reconcile`).
- **Saga**: LIFO rollback planning over completed steps, compensation keys,
  and idempotent compensation tracking.
- **Joins and rollover**: fail-fast `plan_join`, `continue_as_new`,
  `start_guarded` with input digest, `cancel_children`.

## Layout

| File | Role |
| --- | --- |
| `types.blood` | Errors, phases, effect states, options, outcomes, rows, records |
| `state.blood` | Transition table, park/attempt/claim/heartbeat/settle checks, backoff, retry, saga, due wakes, join |
| `cron.blood` | Cron parser, next/latest tick, policies, key helpers |
| `journal.blood` | Journal rows/effects/events, snapshot + stream persistence, recovery |
| `engine.blood` | `Engine`: start, park, wake, cancel, drain, claim, heartbeat, settle, expire, reconcile, signals, guarded start, continue-as-new, effects |
| `runtime.blood` | `RunCtx`, `run_effect`, `execute_run`, `tick`, `recover` |
| `engine_tests.blood` | Engine tests (22) |
| `runtime_tests.blood` | Runtime tests (12) |
| `cron_tests.blood` | Cron tests (7) |
| `state_tests.blood` | Pure state/plan tests (9) |
| `verify_tests.blood` | `pkg/verify` models, mutation gates, property tests (12) |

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
    mut e, "run-1".clone(), 1000u64, opts, policy, handler)?
```

A run that parks (`ctx.park(until_ms)` or `ctx.await_signal(name, until_ms)`)
returns with `outcome == "parked"`; call `execute_run` again at or after
`until_ms` (or after `Engine.signal`) to resume. `tick` and `recover` drive
many runs at once.

File-backed engine:

```blood
let e: durable.execution.Engine = durable.execution.Engine.new_file("/var/lib/chie/runs".clone())
```

A complete runnable demo is in
[`examples/execution_demo.blood`](../../examples/execution_demo.blood).

## Verification

`blood test durable.execution` runs 73 tests:

- **Engine tests (22)**: start idempotence and terminal refusal, park/wake,
  cancel, due wakes, claim/heartbeat/settle fences, lease expiry, unknown and
  reconcile, signals and await, guarded start, continue-as-new, cancel
  children, journal persistence and recovery from snapshot and streams,
  effects and events.
- **Runtime tests (12)**: two-step settle and recorded effects, retry replay
  without re-calling effects, park/resume, await signal, backoff then
  dead-letter, `step_retry`, recorded failed step replay, replay divergence,
  state persistence, tick, recover, saga.
- **Cron tests (7)**: parser forms and errors, next tick, latest tick,
  policies, key helpers, DST-free civil math.
- **State tests (9)**: 18-edge golden table, phase names, park ceiling,
  attempt reconcile table, claim/heartbeat/settle fences, backoff/retry,
  LIFO saga, join, due-wake ordering.
- **Verify tests (12)**: three `pkg/verify` models with conformance SUTs over
  the real `Engine` and `run_effect`:
  - `FenceSpec` (claim/heartbeat/settle/expire/reconcile/cancel):
    exhaustive safety + conformance, plus 8 planted bugs caught by
    `verify.breaks` (`allow_terminal_mutation`, `skip_stale_fence`,
    `skip_lease_fence`, `heartbeat_moves_fence`, `skip_exhaustion`,
    `expire_stays_running`, `reconcile_wrong_outcome`, `cancel_not_terminal`).
  - `ParkSpec` (park/wake/signal/cancel/take):
    exhaustive safety + conformance, plus 7 planted bugs caught by
    `verify.breaks` (`park_on_terminal`, `wake_not_parked`,
    `park_gen_always_bumps`, `signal_no_wake`, `signal_no_dedupe`,
    `cancel_keeps_signals`, `take_keeps_pending`).
  - `EffectSpec` (effect replay/divergence/failure/record-once):
    exhaustive safety + conformance, plus 4 planted bugs caught by
    `verify.breaks` (`replay_calls_again`, `divergence_calls`,
    `failed_replays_ok`, `record_twice`).
  - Property tests: exponential backoff monotonic/capped, park ceiling and
    overdue resume, cron next tick strictly after and within one period,
    retry exhaustion/cap, LIFO saga rollback, fail-fast join.
- **Regression tests (11)**: cron overflow inputs, stale snapshot overlay,
  corrupt snapshot fallback, journals with more than 1024 stream events,
  park survival across snapshot loss with terminal signal clearing, rejected
  fences/heartbeats preserving a live park, prepared-row reuse preserving
  digest and clearing park, runtime signal consumption, `consume_signals`,
  a deterministic 30-trial journal recovery sweep, and `recover_from_streams`
  clearing stale in-memory journal state.

## Benchmarks

`blood bench -k bench_` from the repository root (benchmarks live in the
[`benchmarks`](../../benchmarks) package; Blood 0.0.21, `-O3`, Apple arm64; median
ns/iter):

| Benchmark | ns/iter | p95 ns/iter | Peak RSS |
| --- | ---: | ---: | ---: |
| `bench_plan_park` | 0.25 | 0.26 | 2.0 MiB |
| `bench_plan_retry` | 1.98 | 2.03 | 2.0 MiB |
| `bench_backoff` | 1.96 | 2.00 | 2.0 MiB |
| `bench_cron_next` | 38.64 | 40.38 | 2.1 MiB |
| `bench_saga_rollback` | 99.49 | 102.37 | 2.0 MiB |
| `bench_journal_put_row` | 127.23 | 130.80 | 7.0 MiB |
| `bench_journal_rows_snapshot` | 2112.19 | 2170.26 | 2.7 MiB |
| `bench_engine_park_wake` | 574.17 | 581.95 | 17.7 MiB |
| `bench_engine_start_settle` | 652.47 | 669.53 | 19.5 MiB |
| `bench_engine_claim_heartbeat` | 827.22 | 857.88 | 17.4 MiB |
| `bench_runtime_execute` | 1979.00 | 2054.37 | 22.5 MiB |
| `bench_runtime_replay` | 2582.44 | 2736.59 | 4.5 MiB |

Engine/runtime benchmarks reset the in-memory engine every 4096 iterations so
peak RSS reflects steady-state work rather than unbounded key accumulation.

## Using it from another package

```blood
Dep {
    name: "durable.execution"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "durable/execution" }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
```

It depends on `durable.stream` (and through it `http`); see the root README
for the workspace grants those packages need. From a local checkout use
`.Path { path: "../bloody-durable/durable/execution" }`.

## Limits and notes

- Time is always passed in as `now_ms`; the engine never reads the wall clock.
- The in-memory journal keeps all events; file-backed journals snapshot and
  append to per-run `durable.stream` streams.
- `recover_from_streams` sorts events by `seq` with a stable `sort_by`
  (`O(n log n)`); `due_wakes` uses the same stable sort by
  `(until_ms, key, park_generation)`. Recovery is still intended for startup,
  not hot-path reads.
- `Engine` is single-writer per instance; cross-process coordination is the
  caller's job (the generation fence rejects stale writers).
- Saga compensation is planned and journaled by `durable.execution`; the
  workflow layer (`durable.workflow`) drives the actual compensation calls.
