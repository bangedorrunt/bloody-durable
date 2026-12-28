# durable.actors

Durable actors with call verbs and Blood handlers. The API follows Golem
actors and Rivet call verbs. `durable.actors` is the main package in this
repository. Pure Blood 0.0.25; it uses only `std.sys.Fs` for optional
persistence.

Start with the
[golden-path example](../../examples/golden_path/README.md), then read the
[durable actors guide](../../docs/guides/durable-actors.md). Compatibility:
[Golem mapping](../../docs/guides/golem-mapping.md),
[Rivet mapping](../../docs/guides/rivet-mapping.md), and
[upstream docs parity](../../docs/guides/upstream-parity.md).

## What it does

- **Actor services**: register an `ActorDef` with version, initial state,
  snapshot policy, ephemeral mode and retry metadata.
- **Call verbs**: `call`, `action`, `send` (trigger), idempotency keys,
  read-only calls with cache and TTL, schedule options and queued-call cancel.
- **Single-call FIFO**: one active invocation per actor; later calls queue and
  run in arrival order when the actor is free.
- **Durable replay**: `ActorCtx.host_call` and `ActorCtx.durable_step` record
  results on the actor oplog and return them on replay. Divergent names,
  effects or inputs return `bad_value`. Each completed step is a save point:
  the runtime suspends, persists and replays until the handler returns.
- **Waits**: `sleep`, `sleep_ms`, `new_promise`, `await_promise`,
  `await_promise_until` suspend the invocation. `ActorSystem.tick`,
  `resume`, `drain` and `recover` resume ready actors.
- **Promises and webhooks**: deterministic promise ids and webhook URLs,
  completion with `complete_promise` or `deliver_webhook`.
- **Snapshots and updates**: count and interval snapshot policies,
  `snapshot_now`, `restore_snapshot`, snapshot update, replay update,
  `revert`, copy `fork`, and `phantom_id` routing to a fork record.
- **Retries**: schedules (`Immediate`, `Every`, `Exponential`,
  `Fibonacci`), modifiers (`max`, `within`, `clamp`, `add_delay`, `jitter`,
  `only`), combinators (`then`, `either`, `both`), conditions, rules, and
  `ActorCtx.retry_with` / `retry_about`.
- **Schema constraints**: `Refined` checks for ranges, string length, choices,
  prefixes and suffixes.
- **Storage**: in-memory by default, or one JSON snapshot at
  `<root>/actors.json` for registered definitions, actor records and
  schedules.

## Files

| File | Role |
| --- | --- |
| `types.blood` | Errors, definitions, call options, records, views, history, schedules, fork types, helpers |
| `schema.blood` | Refined input constraints |
| `retry.blood` | Retry policies, conditions, rules and delay decisions |
| `ctx.blood` | Replay context: host calls, durable steps, promises, waits, read-only guards |
| `retry_ctx.blood` | In-invocation retry executor over retry policies |
| `runtime.blood` | `ActorSystem`: calls, queue, drain, tick, resume, recover, promises, schedules, snapshots, forks, updates |
| `actors_tests.blood` | 18 behavior tests |
| `verify_tests.blood` | Test-only `ActorSpec` model, conformance SUT, 6 mutation gates, and 6 property tests (9 tests) |

## Quick start

```blood
fn parse_u64(s: str, fallback: u64) -> u64 {
    try { std.num.parse_u64(s.clone())? } catch {
        std.Malformed { .. } => fallback,
        std.Overflow { .. } => fallback,
    }
}

fn add_handler(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    let cur: u64 = parse_u64(ctx.state.clone(), 0u64)
    let by: u64 = parse_u64(ctx.input.clone(), 0u64)
    ctx.set_state("${cur + by}")
    .Ok(ctx.state.clone())
}
```

Pass `ActorDef.new("Counter", "0")` to `ActorSystem.register`, then call
`ActorSystem.call(mut sys, "Counter", "c1", "add", "2", now_ms, CallOptions.default(), add_handler)`.
Use `provide { std.sys.MemFs }` in tests and `ActorSystem.new_file(root)` to
persist.

## Behavior notes

- Engines take `now_ms`; they never read a wall clock.
- Each completed host call or durable step is a save point. The runtime
  suspends, persists and replays until the handler returns. An effect in
  flight when a crash happens repeats on recovery.
- Read-only calls cache successful output. A write clears the cache. A
  side-effect attempt blocks the actor until `revert`.
- Recurring schedules use the firing time in the call key, so each firing is
  distinct while a repeated tick for the same time is idempotent.
- Replay update requires an idle, unblocked actor. It restores the original
  record if replay suspends or fails.
- Webhook URL generation is local and deterministic. `durable.host.HostExchange`
  serves webhook completion and resumes waiting actors; the package itself
  has no HTTP listener. You can also bind a server to `deliver_webhook` or
  `complete_promise`.
- `fork` copies a record to a new id and marks it phantom. Pass
  `CallOptions { phantom_id: .Some(fork.phantom_id), ..CallOptions.default() }`
  to route a call to that fork.
- The upstream sync contract is in [`parity/contract.json`](../../parity/contract.json).

The `verify_tests.blood` suite uses the test-only `verify` dependency. Run
`blood test durable.actors` from the repository root (27 tests).

For one complete flow with typed JSON state, a durable step, two file-backed
restarts, and an approval promise, see
[`examples/golden_path`](../../examples/golden_path/README.md).
