# Golem docs mapped to bloody-durable

[Blood for Golem](https://golemcloud.github.io/blood-golem/) documents the
`golem` SDK for Golem 1.6 actors written in Blood. This repository provides
library packages with the same actor shapes: `durable.actors` for durable
actors, `durable.stream` for streams and stream I/O, `durable.workflow` for
sagas and replayable workflows, and `durable.execution` for leases, parks,
cron, and journals.

This repository does not ship the `golem` SDK, a Golem server, `golem-blood`,
`golem.yaml`, deploy commands, or host services. The tables below map each
upstream book section to a local task and mark the features that need a host
seam or are outside the library. The pinned source and status live in
[`parity/contract.json`](../../parity/contract.json).

## Upstream page map

| Upstream pages | Local task | Notes |
| --- | --- | --- |
| Start: install, first app, project layout, testing, troubleshooting, ten terms, deploy and update | [Getting started](getting-started.md), [Testing and verification](testing-and-verification.md) | Use a Blood workspace. Build a binary. There is no `golem-blood` project generator or deploy command. |
| Actors: define, values | [Durable actors guide](durable-actors.md) | `ActorDef` registers a type. A plain Blood handler replaces the service and layer pair. `Refined` checks input bounds. |
| Actors: state and updates | [Durable actors guide](durable-actors.md#snapshots-updates-and-forks) | State is a string. Use count or interval snapshots, `snapshot_now`, `restore_snapshot`, `update_actor`, `update_actor_replay`, and `revert`. |
| Actors: instances | [Durable actors guide](durable-actors.md#snapshots-updates-and-forks) | Use `ActorDef.ephemeral` for fresh state per call. `ActorSystem.fork` copies to a new id. Hosted phantom routing is not included. |
| Actors: calling | [Durable actors guide](durable-actors.md#call-verbs) | Use `call`, `action`, `send`, and `cancel_call`. Actors run one call at a time; later calls wait in a FIFO queue. |
| Actors: scheduling | [Durable actors guide](durable-actors.md#schedules) and [Durable execution guide](durable-execution.md#cron) | `schedule_call` handles one-shot and fixed-interval calls. For cron expressions, plan ticks with `durable.execution` and call the actor. |
| Actors: configuration, reflection | [Durable actors guide](durable-actors.md#read-and-inspect) | Set `ActorDef` fields in code. Read state with `view`, `list`, `history`, and `pending_call`. There is no Golem configuration, secret, or reflection host API. |
| Reliability: durability | [Durable actors guide](durable-actors.md#replay-and-durable-steps) | `host_call` and `durable_step` record results in the oplog. Records persist at suspension boundaries. A crash before a suspension reruns the handler from the invocation start. |
| Reliability: retries | [Durable actors guide](durable-actors.md#retries) | `RetryPolicy`, `RetryWhen`, `RetryRule`, `ActorCtx.retry_with`, and `retry_about` follow Golem-shaped schedules and rules. |
| Reliability: sagas | [Durable workflows guide](durable-workflows.md#saga-rollback) | `rollback_checkpoint`, `compensate`, and `run_workflow_saga` compensate in LIFO order. |
| Reliability: waiting for people | [Durable actors guide](durable-actors.md#waits-and-promises) and [Recipes](recipes.md#human-in-the-loop-approval) | `new_promise`, `await_promise`, `complete_promise`, and `deliver_webhook`; workflows use `wait_for` and `signal_workflow`. The host owns the HTTP webhook route. |
| Streams: durable streams | [Durable streams guide](durable-streams.md) and [`DurableReader` / `DurableWriter`](durable-streams.md#durable-reader-and-writer) | Batched JSON reads and writes with the 1 MiB record and 4096 message limits, producer epoch bump, and sequence-gap repair. No Golem HTTP sidecar. |
| Streams: actor streams | [Durable streams guide](durable-streams.md#http-server) | `streams.actor-http-endpoints` is `not_hosted`. Use the stream engine or reader/writer and add your own routes. |
| Web: endpoints, parameters, auth and CORS, routers | [Durable streams guide](durable-streams.md#http-server) | Endpoint generation, OpenAPI, auth, custom CORS policy, and routers are `not_hosted`. The stream layer sends the protocol CORS and security headers. Serve streams with `DurableStreamsApp` or `DurableStreamsShared.New` plus `DurableStreamsExchange`; bind actor calls to your own `http` routes. |
| Web: HTTP client | [Durable streams guide](durable-streams.md#http-client) | Use Blood's `http` package or `durable.stream.Client`. |
| Web: webhooks | [Durable streams guide](durable-streams.md#subscriptions-and-webhooks) | Use `webhook` or `pull-wake` subscriptions with signed callbacks, retries, and JWKS. For actor promises, call `ActorSystem.deliver_webhook`. |
| Web: WebSockets | [Durable streams guide](durable-streams.md#sse) | No WebSocket layer. Use SSE, long-poll, or the host HTTP layer. |
| Web: LLM | Plain Blood HTTP calls inside handlers or journaled steps | No `golem-ai` library. Call the provider API through `http`. Use a host call or durable step for replay safety. |
| Data: databases, Postgres, MySQL, Ignite | Host database behind journaled effects | No SQL or database layer in these packages. Keep actor state as JSON or use streams; put database work behind `host_call` or `ctx.step`. |
| Host: files, storage, history, logging and tracing | [Durable actors guide](durable-actors.md#read-and-inspect), [Durable execution guide](durable-execution.md#journal-and-recovery) | Use `std.sys.Fs` and file-backed engines. Read `ActorSystem.history`, `Engine.events_for`, `Engine.effects_for`, and `workflow_history`. Permission cards and quotas are not included. |
| Functions: define, call, middleware | Plain Blood functions and handlers | No decorators or middleware pipeline. Call functions directly or dispatch by a name string. |
| Plugins: log processors | Host logging or stream consumers | Not included. Read engine events or stream data from your own worker. |
| Reference: how it works, compatibility, temporary parts, agent skills | This page, [Upstream docs parity](upstream-parity.md), and package READMEs | Local agent skills live under [`skills/`](../../skills/README.md). |

## Golem parity surfaces

The contract tracks these Golem surfaces:

| Surface | Status | Local API |
| --- | --- | --- |
| `actor.typed-service` | `full` | `ActorDef`, `CallOptions`, `Refined.validate` |
| `actor.call-verbs` | `full` | `ActorSystem.call`, `action`, `send`, `cancel_call` |
| `actor.idempotency` | `full` | `CallOptions.with_key`, `ActorSystem.call` |
| `actor.read-only-cache` | `full` | `CallOptions.read_only`, `READ_ONLY_SIDE_EFFECT`, `ActorSystem.revert` |
| `actor.durable-steps` | `adapted` | `ActorCtx.host_call`, `durable_step`, `has_host_result` |
| `actor.snapshots` | `full` | `ActorDef.snapshot_every`, `snapshot_every_ms`, `snapshot_now`, `restore_snapshot` |
| `actor.update-revert` | `full` | `update_actor`, `update_actor_replay`, `revert` |
| `actor.fork` | `adapted` | `ActorSystem.fork`, `ActorFork` |
| `actor.retries` | `full` | `RetryPolicy`, `RetryWhen`, `RetryRule`, `retry_with`, `retry_about` |
| `actor.promises-webhooks` | `adapted` | `new_promise`, `await_promise`, `await_promise_until`, `complete_promise`, `deliver_webhook` |
| `actor.schedules` | `full` | `schedule_call`, `cancel_schedule`, `tick` |
| `actor.sagas` | `full` | `WfCtx.rollback_checkpoint`, `compensate`, `run_workflow_saga` |
| `streams.reader-writer` | `adapted` | `DurableReader`, `DurableWriter`, `WriterConfig`, `ReaderConfig` |
| `streams.actor-http-endpoints` | `not_hosted` | No local symbols; use stream I/O plus your routes |
| `hosted.actor-http-api` | `not_hosted` | No local symbols; bind your HTTP server to `ActorSystem` |
| `hosted.agent-runtime` | `not_hosted` | No local symbols; run workflows in your own process |

`full` means the library covers the surface. `adapted` means the behavior has
a documented local difference. `not_hosted` means the feature belongs to a
hosted service. The contract has no `missing` Golem surface.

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
    let first: durable.actors.ActorCallResult = durable.actors.ActorSystem.call(
        mut sys, "Counter", "tea", "add", "40", 1000u64,
        durable.actors.CallOptions.default(), counter)?
    let again: durable.actors.ActorCallResult = durable.actors.ActorSystem.call(
        mut sys, "Counter", "tea", "add", "2", 1001u64,
        durable.actors.CallOptions.default(), counter)?
}
```

Call a handler with `ActorSystem.call` or `action`. `send` triggers a call and
returns `CallInfo`. A call with `CallOptions.with_key("k")` returns the stored
first result when repeated. A read-only call caches its output and blocks the
actor with `read_only_side_effect` if the handler tries a side effect.

## Durable steps and promises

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

fn pay(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    let hook: durable.actors.WebhookHandle = ctx.new_promise("payment")?
    let body: str = ctx.await_promise(hook.id.clone())?
    ctx.set_state(body.clone())
    .Ok(body)
}
```

`durable_step(name, effect, input, f)` records one result at a suspension
boundary. `host_call(name, input, f)` records a host call. Both replay from the
oplog on resume. A changed name, effect, or input returns `bad_value`.
`sleep` parks the call until `now_ms` reaches the deadline. `await_promise`
parks until `complete_promise` or `deliver_webhook` supplies a body; add a
deadline with `await_promise_until`.

Resume with `ActorSystem.resume`, `drain`, `tick`, or `recover`. A promise URL
is a deterministic string such as `http://host/webhooks/counter/p_...`. The
package has no HTTP server. Your host serves that route and calls
`ActorSystem.deliver_webhook`.

## Retries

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

The retry module provides `Retry.immediate`, `every`, `exponential`, and
`fibonacci` schedules. Modifiers are `max`, `within`, `clamp`, `add_delay`,
`jitter`, and `only`; combinators are `then`, `either`, and `both`. Use
`retry_delay` for pure planning and `retry_about` to supply condition data.
`Refined` validates integers, text length, choices, prefixes, and suffixes.

## Streams on the Golem shape

```blood
provide { std.sys.MemFs } {
    let e: durable.stream.Engine = durable.stream.Engine.new_memory()
    let cfg: durable.stream.WriterConfig = durable.stream.WriterConfig {
        path: "actors/io".clone(),
        batch_size: 2u64,
        producer_id: "io-w".clone(),
        ..durable.stream.WriterConfig.new("actors/io".clone())
    }
    let w: durable.stream.DurableWriter = durable.stream.DurableWriter.new(cfg)
    let _ = durable.stream.DurableWriter.write(mut e, mut w, "{\"n\":1}".clone(), 0u64)?
    let closed: durable.stream.DurableWriteOutcome = durable.stream.DurableWriter.close(mut e, mut w, 1u64)?
    let r: durable.stream.DurableReader = durable.stream.DurableReader.new(
        durable.stream.ReaderConfig.new("actors/io".clone()))
    let batch: durable.stream.DurableReadOutcome = durable.stream.DurableReader.read(mut e, mut r, 2u64)?
}
```

`DurableWriter` buffers JSON values, flushes at `batch_size` or on close,
repairs producer sequence gaps, bumps a stale producer epoch, and retries
transient I/O. `DurableReader` pages JSON entries and tracks closure. Limits
are 1 MiB per record or body and 4096 messages per batch. Read the
[Durable streams guide](durable-streams.md#durable-reader-and-writer) for the
full behavior and HTTP layer.

## Differences to plan for

- **Concurrency:** one active call per actor; later calls wait in FIFO order.
  Golem 1.6 also serializes invocations, but this library does not overlap
  them.
- **Code shape:** use `ActorDef`, a plain `ActorCtx` handler, and explicit
  `now_ms`. There are no `@derive(golem.Actor)` services, layers, typed linear
  clients, or `golem.Cx` wrappers.
- **Durability boundary:** host calls and durable steps persist at suspension
  boundaries. A crash in the middle of a handler before a suspension reruns
  from the invocation start. Write remote effects with an idempotency key.
- **State storage:** actor state is one JSON string in memory or in
  `<root>/actors.json`. There are no per-actor databases, file snapshots, or
  custom snapshot traits.
- **HTTP and web:** no generated endpoints, OpenAPI spec, auth, CORS, routers,
  WebSockets, LLM helpers, or permission cards. Use `durable.stream` HTTP
  layers, the `http` package, and your own routes.
- **Hosting:** no gateway, agent runtime, control plane, or deploy tooling.
  Build a Blood binary and choose memory or file-backed storage.

## Choose the local guide

| You need | Read |
| --- | --- |
| Actor handlers, calls, cache, snapshots, forks, retries | [Durable actors guide](durable-actors.md) |
| Stream protocol, HTTP server, SSE, subscriptions, reader/writer | [Durable streams guide](durable-streams.md) |
| Sagas, replayable workflows, signals, history | [Durable workflows guide](durable-workflows.md) |
| Leases, parks, cron, journal recovery | [Durable execution guide](durable-execution.md) |
| Full surface status and upstream links | [Upstream docs parity](upstream-parity.md) |
