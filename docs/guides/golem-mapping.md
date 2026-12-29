# Golem docs mapped to bloody-durable

[Blood for Golem](https://golemcloud.github.io/blood-golem/) documents the
`golem` SDK for Golem 1.6 actors written in Blood. This repository provides
library packages with the same actor shapes: `durable.actors` for durable
actors, `durable.host` for the in-process actor HTTP API, webhooks, journaled
agent turns and LLM helpers, `durable.stream` for streams, stream I/O and the
WebSocket bridge, `durable.sql` for per-actor SQLite, `durable.deploy` for
`golem.yaml` config and deploy commands, `durable.workflow` for sagas and
replayable workflows, and `durable.execution` for leases, parks, cron, and
journals.

Rivet Actors and Workflows are the primary model. Golem ideas add complements:
snapshots, update/revert, fork/phantom, retry policies, `Refined`, read-only
caches, promises and webhooks, rollback checkpoints, stream reader/writer,
and host/deploy hooks. This repository does not ship the upstream `golem` SDK,
`golem-blood`, a hosted Golem control plane, JWT issuance, per-actor policies,
or an agent sandbox. It ships a Golem-like `golem.yaml` subset, a deploy plan/manifest CLI,
a config-driven server (`durable.deploy` and [`examples/golem`](../../examples/golem/README.md)),
per-actor SQLite (`durable.sql`), a WebSocket stream bridge, and LLM helpers.
The tables below map each upstream book section to a local task and mark the
features that need a host seam or are outside the library. The pinned source
and status live in [`parity/contract.json`](../../parity/contract.json).

## Upstream page map

| Upstream pages | Local task | Notes |
| --- | --- | --- |
| Start: install, first app, project layout, testing, troubleshooting, ten terms, deploy and update | [Getting started](getting-started.md), [Testing and verification](testing-and-verification.md), [`durable.deploy`](../../durable/deploy/README.md) | Use a Blood workspace and build a binary. `durable.deploy` reads a `golem.yaml` subset and runs `plan`, `deploy [--dry-run]`, and `serve`; there is no `golem-blood` project generator or hosted control plane. |
| Actors: define, values | [Durable actors guide](durable-actors.md) | `ActorDef` registers a type. A plain Blood handler replaces the service and layer pair. `Refined` checks input bounds. |
| Actors: state and updates | [Actors guide](durable-actors.md#state-and-vars) | State and vars are strings. Use JSON or per-actor SQLite. Golem complements add snapshots, `snapshot_now`, `restore_snapshot`, `update_actor`, `update_actor_replay`, and `revert`. |
| Actors: instances | [Durable actors guide](durable-actors.md#snapshots-updates-and-forks) | Use `ActorDef.ephemeral` for fresh state per call. `ActorSystem.fork` copies to a new id and marks it as a phantom; pass `CallOptions.phantom_id` to route calls to the fork. |
| Actors: calling | [Actors guide](durable-actors.md#actions-and-concurrency) | Use `ActorRuntime` `ActorRef.action` and `dispatch`. Actions run in parallel and park at waits; state at waits persists. Legacy `ActorSystem.call`, `send`, and `cancel_call` keep the FIFO core. |
| Actors: scheduling | [Actors guide](durable-actors.md#schedules-and-cron) | `ActorCtx.schedule_after`/`schedule_at`, `ActorRuntime.cron_every`/`cron_set`, and `tick` handle one-shot, fixed-interval, and five-field UTC cron jobs with history. Legacy `schedule_call` remains. |
| Actors: configuration, reflection | [Durable actors guide](durable-actors.md#read-and-inspect), [`durable.deploy`](../../durable/deploy/README.md) | Set `ActorDef` fields in code or in the `golem.yaml` actor subset (`type`, `initial_state`, `version`, `ephemeral`, snapshot policy, `max_attempts`). Read state with `view`, `list`, `history`, and `pending_call`. There is no secret or reflection host API. |
| Reliability: durability | [Durable actors guide](durable-actors.md#replay-and-durable-steps) | `host_call` and `durable_step` record results in the oplog. Each completed step is a save point: the runtime suspends, persists and replays until the handler returns. An effect in flight when a crash happens repeats on recovery; use idempotency keys for remote effects. |
| Reliability: retries | [Durable actors guide](durable-actors.md#retries) | `RetryPolicy`, `RetryWhen`, `RetryRule`, `ActorCtx.retry_with`, and `retry_about` follow Golem's retry schedules and rules. |
| Reliability: sagas | [Durable workflows guide](durable-workflows.md#saga-rollback) | `rollback_checkpoint`, `compensate`, and `run_workflow_saga` compensate in LIFO order. |
| Reliability: waiting for people | [Durable actors guide](durable-workflows.md#sleep-and-signals) and [Recipes](recipes.md#human-in-the-loop-approval) | Actor workflows use `ctx.sleep`, `wait_for`, and `signal_workflow`. Golem complements add `new_promise`, `await_promise`, `complete_promise`, and `deliver_webhook`; `HostExchange` serves `POST /webhooks/{name}/{promise_id}`. |
| Streams: durable streams | [Durable streams guide](durable-streams.md) and [`DurableReader` / `DurableWriter`](durable-streams.md#durable-reader-and-writer) | Batched JSON reads and writes over the engine or HTTP with the 1 MiB record and 4096 message limits, producer epoch bump, and sequence-gap repair. |
| Streams: actor streams | [Durable streams guide](durable-streams.md#http-server) | `actor_stream_path` and `HostExchange` map `/actors/{type}/{id}/streams/...` to stream path `actors/{type}/{id}/...`. `HostExchange` checks actor existence and bearer auth for those paths. It also projects actor events into `actors/{type}/{id}/events` and event-named streams. The standalone stream server does not check actor existence or per-actor auth. |
| Web: endpoints, parameters, auth and CORS, routers | [Durable streams guide](durable-streams.md#http-server), [Host services guide](host-services.md) | `HostExchange` serves actor call, view, history, promise and webhook routes with optional bearer-token auth. OpenAPI generation, custom CORS policy, JWT issuance, and per-actor policies are not included. The stream layer sends the protocol CORS and security headers. |
| Web: HTTP client | [Durable streams guide](durable-streams.md#http-client) | Use Blood's `http` package or `durable.stream.Client`. |
| Web: webhooks | [Durable streams guide](durable-streams.md#subscriptions-and-webhooks) | Use `webhook` or `pull-wake` subscriptions with signed callbacks, retries, and JWKS. For actor promises, call `ActorSystem.deliver_webhook`. |
| Web: WebSockets | [Durable streams guide](durable-streams.md#websocket-bridge) | `durable.stream.ws_serve(port)` serves `/ws/{stream-path}` on a separate listener: text/binary frames append stream bytes, and new stream bytes return as binary frames. `http.WsConn` and `ws_stream_url` help clients. No TLS or per-stream auth in the bridge. |
| Web: LLM | [Host services guide](host-services.md) | `durable.host` `AgentDef` and `HostExchange` serve durable `AgentSession` actors through a `ToolExecutor` layer: prompt, steer, abort, child sessions, SQLite turn mirror, and streamed delta/message events. Legacy agent runs journal chat turns. `llm_chat`, `llm_structured<T>`, `llm_tool_loop`, and `llm_journaled_tool_loop` add retries, JSON-schema output, and tool loops. No sandbox, code generator, MCP client, or `golem-ai` library. |
| Data: databases, Postgres, MySQL, Ignite | [Per-actor SQLite with `durable.sql`](../../durable/sql/README.md) | Blood ships `sql`, `sql.sqlite`, and `bsqlite`. `durable.sql` maps each actor to `<root>/actors/<type>/<id>.sqlite` with `exec`, `query`, `query_as`, `migrate`, and journaled `step_exec` / `step_query` helpers. There is no Postgres, MySQL, or Ignite layer. |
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
| `actor.durable-steps` | `full` | `ActorCtx.host_call`, `durable_step`, `has_host_result`, `ActorSystem.recover` |
| `actor.snapshots` | `full` | `ActorDef.snapshot_every`, `snapshot_every_ms`, `snapshot_now`, `restore_snapshot` |
| `actor.update-revert` | `full` | `update_actor`, `update_actor_replay`, `revert` |
| `actor.fork` | `full` | `ActorSystem.fork`, `ActorFork`, `CallOptions.phantom_id` |
| `actor.retries` | `full` | `RetryPolicy`, `RetryWhen`, `RetryRule`, `retry_with`, `retry_about` |
| `actor.promises-webhooks` | `full` | `new_promise`, `await_promise`, `await_promise_until`, `complete_promise`, `deliver_webhook`, `HostExchange` |
| `actor.schedules` | `full` | `schedule_call`, `cancel_schedule`, `tick` |
| `actor.sagas` | `full` | `WfCtx.rollback_checkpoint`, `compensate`, `run_workflow_saga` |
| `streams.reader-writer` | `full` | `DurableReader`, `DurableWriter`, `HttpDurableReader`, `HttpDurableWriter`, `WriterConfig`, `ReaderConfig` |
| `streams.actor-http-endpoints` | `adapted` | `actor_stream_path`, `DurableStreamsExchange`, `HostExchange` |
| `hosted.actor-http-api` | `adapted` | `ActorHost`, `ActorHost.New`, `HostExchange`, `HostHandler` |
| `hosted.agent-runtime` | `adapted` | `AgentDef`, `AgentTurn`, `AgentRun`, `HostExchange` |
| `actor.sqlite` | `adapted` | `actor_db_path`, `exec`, `query`, `query_as`, `migrate`, `step_exec`, `step_query`, `check` |
| `streams.websocket-bridge` | `adapted` | `ws_serve`, `ws_stream_url`, `ws_request_stream_path`, `WsStreamConfig` |
| `hosted.llm-helpers` | `adapted` | `llm_chat`, `llm_structured`, `llm_tool_loop`, `llm_journaled_tool_loop`, `LlmMessage`, `LlmTool` |
| `hosted.yaml-deploy` | `adapted` | `parse_app_config`, `load_app_config`, `build_plan`, `apply_deploy`, `run_cli`, `serve_app` |

`full` means the library covers the surface. `adapted` means the behavior has
a documented local difference. The contract has no `not_hosted` or `missing`
Golem surface.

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
is a deterministic string such as `http://host/webhooks/counter/p_...`.
`durable.host.HostExchange` serves that route and calls
`ActorSystem.deliver_webhook`, then resumes the waiting actor. The actor
package itself has no HTTP server.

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

## Per-actor SQLite

`durable.sql` puts each actor's SQLite database at
`<root>/actors/<type>/<id>.sqlite`. Direct calls open the file and run SQL:

```blood
let count: i64 = durable.sql.scalar_i64(
    "/data/app".clone(), "Note".clone(), "n1".clone(),
    "SELECT COUNT(*) FROM notes", [])?
let rows: Vec<Vec<durable.sql.SqlValue>> = durable.sql.query(
    "/data/app".clone(), "Note".clone(), "n1".clone(),
    "SELECT body FROM notes WHERE id = ?",
    [durable.sql.SqlValue.int(1i64)])?
```

In a handler, `step_exec` and `step_query` journal the statement and parameters
through the actor oplog. Replay returns the recorded change count or rows
without running SQL again:

```blood
let inserted: i64 = durable.sql.step_exec(
    mut ctx, "/data/app".clone(), "insert".clone(),
    "INSERT INTO notes(body) VALUES(?)",
    [durable.sql.SqlValue.text(ctx.input.clone())])?
```

`migrate` applies `sql.Migration` values once, `exec_script` runs a script,
`query_as<T>` decodes rows into a `sql.Row` struct, and `check` runs
`PRAGMA integrity_check`. See [`durable/sql/README.md`](../../durable/sql/README.md).

## WebSocket bridge and LLM helpers

`durable.stream.ws_serve(port)` bridges WebSocket frames to a stream. Text and
binary frames append bytes to `/ws/{stream-path}`; new stream bytes return as
binary frames. `ws_stream_url` and `ws_request_stream_path` map paths, and
`http.WsConn` is the client. The `golem.yaml` `ws_port` (default 8082, `0`
disables it) controls the bridge started by `durable.deploy.serve_app`.

For LLM calls outside the `/agents` route, `durable.host` provides
`llm_chat` (retries), `llm_structured<T>` (`response_format: json_schema`),
`llm_tool_loop` (dispatch tool calls until the model stops), and
`llm_journaled_tool_loop` (record model rounds and tool results as
`durable.execution.Engine` effects so replays skip the model and dispatch).
See [Host services guide](host-services.md#llm-helpers).

## golem.yaml and deploy commands

`durable.deploy` reads this YAML subset:

```yaml
name: demo
listen: 127.0.0.1:8081
ws_port: 8082
storage: ""
actors:
  - type: Counter
    initial_state: "0"
agents:
  - name: echo
    model_url: http://127.0.0.1:11434/v1/chat/completions
    model: llama3.2
    max_turns: 8
```

Use the runnable example and its sample config:

```sh
blood build examples_golem.main -o ./golem
./golem plan examples/golem/golem.yaml
./golem deploy examples/golem/golem.yaml --dry-run
./golem deploy examples/golem/golem.yaml
./golem serve examples/golem/golem.yaml
```

`plan` validates unique actor types and agent names and prints ordered steps.
`deploy` writes `<config_dir>/.golem/deploy.json`; `--dry-run` prints the plan
without writing. `serve` runs the HTTP host on `listen` and, when `ws_port` is
not zero, `ws_serve` on that port. The generic handler supports `get`/`state`,
`set`, `echo`, `add`, and stores the input for other methods. Empty `storage`
uses memory; a path stores actors and sessions in the actor bundle under
`<storage>` (`meta.json`, `events.json`, `records/`, `actors/` SQLite) and
streams under `<storage>/streams`. See
[`durable/deploy/README.md`](../../durable/deploy/README.md).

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
- **State storage:** actor state is one JSON string in each actor record at
  `<root>/records/<type>/<id>.json`; saves write only changed actors. A legacy
  `<root>/actors.json` snapshot still loads. `durable.sql` adds a separate
  per-actor SQLite file at `<root>/actors/<type>/<id>.sqlite` with journaled
  SQL steps, lazy fork copies, and `actor_transaction` / `db_transaction`.
- **HTTP and web:** no generated endpoints, OpenAPI spec, per-actor auth,
  custom CORS, routers, or permission cards. `HostExchange` serves fixed
  actor, webhook, session, and legacy agent routes with one optional bearer
  token and projects actor events into streams; `durable.stream.ws_serve`
  adds a WebSocket bridge; `durable.host` adds LLM helpers. Use the `http`
  package for custom routes.
- **Hosting:** the `durable.deploy` CLI and `examples/golem` server read a
  `golem.yaml` subset, write a local deploy manifest, and serve actors, agents,
  streams, and WebSockets. There is no hosted gateway, control plane, or
  autoscaling runtime.

## Choose the local guide

| You need | Read |
| --- | --- |
| Actor handlers, calls, cache, snapshots, forks, retries | [Durable actors guide](durable-actors.md) |
| Stream protocol, HTTP server, SSE, subscriptions, reader/writer | [Durable streams guide](durable-streams.md) |
| Sagas, replayable workflows, signals, history | [Durable workflows guide](durable-workflows.md) |
| Leases, parks, cron, journal recovery | [Durable execution guide](durable-execution.md) |
| Full surface status and upstream links | [Upstream docs parity](upstream-parity.md) |
