# Upstream docs parity

This repository tracks four upstream projects in
[`parity/contract.json`](../../parity/contract.json). The contract pins each
source, lists the local package and symbols for each surface, and records a
status. These guides turn the upstream docs and guides into Blood tasks.

| Upstream | Pinned reference | Local guide | Main packages |
| --- | --- | --- | --- |
| Golem | [Blood for Golem](https://golemcloud.github.io/blood-golem/) (`docs-2026-12-28`) | [Golem mapping](golem-mapping.md) | `durable.actors`, `durable.host`, `durable.stream`, `durable.sql`, `durable.deploy`, `durable.workflow`, `durable.execution` |
| Rivet Actors | [Rivet docs](https://rivet.dev/docs/actors/) (`docs-2026-12-28`) | [Rivet mapping](rivet-mapping.md) | `durable.actors`, `durable.execution`, `durable.stream` |
| Durable Streams | [Durable Streams protocol](https://github.com/durable-streams/durable-streams) (`protocol-2026-12-28`) | [Durable streams guide](durable-streams.md) | `durable.stream` |
| XState | [XState docs](https://stately.ai/docs/xstate) (`6.0.0-beta.15`) | [XState guide](xstate.md) | `xstate` |

Contract version `1`, local version `0.6.0`, updated `2026-12-29`.

## Status values

| Status | Meaning |
| --- | --- |
| `full` | The local package covers the surface and has tests. |
| `adapted` | The local package has the behavior with a documented difference. |
| `not_hosted` | The upstream feature belongs to a hosted service, not this library. |
| `missing` | A known gap that needs work. |

The current contract has 33 surfaces: 23 `full`, 10 `adapted`, 0
`not_hosted`, and 0 `missing`. `parity/contract_tests.blood` checks parsing,
validation, fingerprint stability, drift, and malformed contracts.

## Live comparison

On 2026-12-28 the official
`@durable-streams/server-conformance-tests@0.3.7` suite ran against the Blood
server and the upstream `@durable-streams/server@0.3.9` reference server.
Each run passed 332 tests with 6 skipped (exit 0); the 6 skipped tests are the
opt-in reserved subscription API checks. Live `xstate@6.0.0-beta.15` ran the
176 cases in `xstate/conformance_tests.blood` and matched all 176. On
2026-12-29 the Rivet live example (`blood run examples_rivet_live.main`) passed
keys, cron, connections, workflow SQL, sleep, signal, events, two restarts,
bundle files, lazy fork, transaction, and read-only cache.
The Rivet, Golem, Durable Streams, and XState docs were checked on 2026-12-28.
See
[Testing and verification](testing-and-verification.md#live-comparison) for
tools, commands, and known limits.

## Surface map

| Surface | Upstream | Local package | Status | Local symbols and notes |
| --- | --- | --- | --- | --- |
| `actor.typed-service` | Golem | `durable.actors` | `full` | `ActorDef`, `CallOptions`, `Refined.validate`. Typed actor definitions and input constraints. |
| `actor.call-verbs` | Golem | `durable.actors` | `full` | `ActorSystem.call`, `action`, `send`, `cancel_call`. Legacy FIFO core; `ActorRuntime` adds parallel actions, keys, and lifecycle hooks. |
| `actor.idempotency` | Golem | `durable.actors` | `full` | `CallOptions.with_key`. Repeating a key returns the stored first result. |
| `actor.read-only-cache` | Golem | `durable.actors` | `full` | `CallOptions.read_only`, `READ_ONLY_SIDE_EFFECT`, `ActorSystem.revert`. Cache, TTL, invalidation, and side-effect blocking. |
| `actor.durable-steps` | Golem | `durable.actors` | `full` | `ActorCtx.host_call`, `durable_step`, `has_host_result`, `ActorSystem.recover`. Each completed step is a save point; the runtime suspends, persists and replays until the handler returns. An effect in flight at crash time repeats on recovery. |
| `actor.snapshots` | Golem | `durable.actors` | `full` | `ActorDef.snapshot_every`, `snapshot_every_ms`, `snapshot_now`, `restore_snapshot`. State is a JSON string in each actor record; legacy `actors.json` snapshots still load. |
| `actor.update-revert` | Golem | `durable.actors` | `full` | `update_actor`, `update_actor_replay`, `revert`. Update by snapshot or replay; restore the old record if replay fails or suspends. |
| `actor.fork` | Golem | `durable.actors` | `full` | `ActorSystem.fork`, `ActorFork`, `CallOptions.phantom_id`. A fork copies the record into a new id at once, copies SQLite on first database use, and marks it as a phantom; `phantom_id` routes calls to that fork. |
| `actor.retries` | Golem | `durable.actors` | `full` | `RetryPolicy`, `RetryWhen`, `RetryRule`, `ActorCtx.retry_with`, `retry_about`. Attempt result and wake deadline persist in the replay log and survive restart. |
| `actor.promises-webhooks` | Golem | `durable.actors` | `full` | `new_promise`, `await_promise`, `await_promise_until`, `complete_promise`, `HostExchange`. URLs are deterministic; `HostExchange` serves `POST /webhooks/{name}/{promise_id}` and resumes the waiting actor. |
| `actor.schedules` | Golem | `durable.actors` | `full` | `schedule_call`, `cancel_schedule`, `tick`. One-shot and recurring calls at explicit times. |
| `actor.sagas` | Golem | `durable.workflow` | `full` | `WfCtx.rollback_checkpoint`, `compensate`, `run_workflow_saga`, plus actor workflow `checkpoint`, `rollback_checkpoint`, `rollback`, and `step_rollback` compensation callbacks. LIFO compensation lives in the workflow layers. |
| `streams.protocol` | Durable Streams | `durable.stream` | `full` | `Engine.create`, `append`, `read`, `sse_live_step`; HTTP server layers and client. Producers, forks, TTL, JSON mode, SSE, and subscriptions. |
| `streams.reader-writer` | Golem | `durable.stream` | `full` | `DurableReader`, `DurableWriter`, `HttpDurableReader`, `HttpDurableWriter`, `WriterConfig`, `ReaderConfig`. Engine and HTTP-backed batching, 1 MiB record and 4096 message limits, epoch bump, and sequence-gap repair. |
| `streams.subscriptions` | Durable Streams | `durable.stream` | `full` | `SubscriptionEngine`, `DurableStreamsApp`, `DurableStreamsExchange`. Glob stream sets, pull-wake leases, webhook signatures, JWKS. |
| `execution.leases-parks` | Rivet Actors | `durable.execution` | `full` | `Engine.claim`, `heartbeat`, `park_until`, `wake_checked`, `execute_run`. Leases, fences, parks, signals, cron, and journal recovery. |
| `actor.keys` | Rivet Actors | `durable.actors` | `full` | ActorRuntime.get_or_create, ActorRuntime.get, ActorRef, actor_id_from_key, ActorBehavior. Rivet actor keys: empty key maps to default; non-empty key lists hash with opaque_id. Keys and vars persist in the actor snapshot. |
| `actor.actions` | Rivet Actors | `durable.actors` | `full` | ActorRuntime.call_action, ActorRef.action, ActorRef.dispatch, CallOptions.parallel. Parallel actor actions park at waits or SQL effects and resume. State at waits persists and later actions see prior state. Dotted action names are strings. |
| `actor.lifecycle` | Rivet Actors | `durable.actors` | `full` | ActorBehavior, wake_actor, ActorRuntime.sleep_actor, ActorRuntime.destroy_actor, ActorRuntime.migrate_actor. Hooks onMigrate, onCreate, onFork, createVars, onWake, onSleep, onDestroy, onBeforeConnect, onConnect, onDisconnect, onEvent, and onBeforeActionResponse run in order and persist state. |
| `actor.connections-events` | Rivet Actors | `durable.actors` | `full` | ActorRuntime.connect, ActorRuntime.disconnect, ActorRuntime.deliver_connection_event, ActorCtx.broadcast, ActorCtx.send_event, ActorRuntime.events_for. Connections, event logs, and per-connection queues persist. Broadcast and send_event target actor connections; deliver_connection_event routes to onEvent or the onEvent action. No network mesh or hosted presence service. |
| `actor.schedules-cron` | Rivet Actors | `durable.actors` | `full` | ActorCtx.schedule_after, ActorCtx.schedule_at, ActorRuntime.cron_every, ActorRuntime.cron_set, ActorRuntime.cron_history, ActorRuntime.tick. One-shot schedules, fixed intervals, five-field UTC cron, fire info, tick firing, and bounded cron history. A host drives time with now_ms. |
| `actor.sqlite-rivet` | Rivet Actors | `durable.actors` | `adapted` | ActorCtx.db_exec, ActorCtx.db_query, ActorCtx.db_migrate, ActorCtx.db_transaction, WorkflowContext.db_exec, actor_query, actor_sql_check, actor_transaction. Per-actor SQLite records SQL effects that run once and replay, including lazy fork database copies and transactions. Workflow SQL saves a pending effect before execution and a result after, so a crash window repeats it; it is at least once. No Drizzle ORM or profiling UI. |
| `actor.workflows` | Rivet Actors | `durable.actors` | `full` | ActorDef.workflow, WorkflowContext, ActorRuntime.start_workflow, resume_workflow, signal_workflow, queue_send, tick_workflows, workflow_history, workflow_inspect, and `_with` closure variants. Workflows are actor mode run and share keys, state, vars, SQLite, actions, events, and schedules. Scoped occurrence effects support repeated step/sleep/queue names in loops and branches. Step retries, backoff, and timeouts use WorkflowStepOptions. Durable queues support single, batch, timeout, and multi-queue waits. Join, race, scoped_loop, checkpoint rollback, step_rollback compensation callbacks, automatic terminal compensation, progress events, inspection, bounded effects/checkpoints/queues/branches, signals, SQL effects, broadcast, schedules, history, cancel, and restart recovery are covered. A host drives due runs with tick. |
| `actor.testing` | Rivet Actors | `durable.actors` | `full` | examples_rivet_live.main, ActorSpec. Blood tests cover actor behavior, a state machine model with mutation gates, and a file-backed live example that exercises keys, cron, events, workflow SQL, sleep, signal, and restarts. |
| `xstate.core` | XState | `xstate` | `adapted` | `Machine.initial`, `step`, `check`, `machineFromJSON`, `NamedAction`. JSON AST expressions replace JavaScript. |
| `xstate.actors` | XState | `xstate` | `adapted` | `ActorSystem.spawn`, `send`, `advance`, `run`. Deterministic host-driven actors and virtual timers; no async actors or observables. |
| `streams.actor-http-endpoints` | Golem | `durable.stream` | `adapted` | `actor_stream_path`, `DurableStreamsExchange`, `HostExchange`. Paths `/actors/{type}/{id}/streams/...` map to stream path `actors/{type}/{id}/...`. `HostExchange` checks actor existence, applies bearer auth, and projects actor events into actor streams; the standalone stream server does not check actors. |
| `hosted.actor-http-api` | Golem | `durable.host` | `adapted` | `ActorHost`, `ActorHost.New`, `HostExchange`, `HostHandler`, `HostWorkflowHandler`, `ActorHost.tick`. Routes for call, view, history, promises, webhooks, workflow start/resume/history/inspect/signal/cancel, queue send, fork, delete, tick, and sessions with optional bearer-token auth. Route handlers load persisted state, tick, and drive workflows; workflow progress events project to actor streams. No JWT issuance, per-actor policies, OpenAPI, or control plane. |
| `hosted.agent-runtime` | Golem | `durable.host` | `adapted` | `AgentDef`, `AgentSessionSnapshot`, `AgentSessionTurn`, `ToolExecutor`, `AgentTurn`, `HostExchange`. Durable `AgentSession` actors with prompt replay, steering, abort, child sessions, SQLite turn mirror, stream events, and tool loops; legacy turns use the Engine journal. No sandbox, code generator, token streaming, or MCP client. |
| `actor.sqlite` | Golem | `durable.sql` | `adapted` | `actor_db_path`, `exec`, `exec_script`, `migrate`, `query`, `query_as`, `scalar_i64`, `scalar_text`, `step_exec`, `step_query`, `check`. Per-actor SQLite at `<root>/actors/<type>/<id>.sqlite` on Blood's `sql`, `sql.sqlite`, and `bsqlite`; no ORM, connection pool, or Postgres/MySQL/Ignite layer. |
| `streams.websocket-bridge` | Golem | `durable.stream` | `adapted` | `ws_serve`, `ws_stream_url`, `ws_request_stream_path`, `WsStreamConfig`, `http.WsConn`. Separate listener maps `/ws/{stream-path}` frames to stream append/read; no TLS or per-stream auth. |
| `hosted.llm-helpers` | Golem | `durable.host` | `adapted` | `llm_chat`, `llm_structured`, `llm_tool_loop`, `llm_journaled_tool_loop`, `LlmMessage`, `LlmTool`, `LlmReply`, `LlmRetry`. Retries, JSON-schema output, direct and journaled tool loops; no sandbox, MCP client, or model gateway. |
| `hosted.yaml-deploy` | Golem | `durable.deploy` | `adapted` | `AppConfig`, `parse_app_config`, `load_app_config`, `build_plan`, `apply_deploy`, `run_cli`, `serve_app`. `golem.yaml` subset, `plan`/`deploy`/`serve`, `.golem/deploy.json` manifest, config-driven server and WebSocket bridge; no `golem-blood` generator, hosted control plane, or OpenAPI. |

## Use these guides in place of upstream docs

- **Rivet:** Start with [Rivet mapping](rivet-mapping.md). It maps the actor
  docs pages and the guide topics to Blood equivalents. Actions map to
  `durable.actors`; workflows map to actor mode `run` with `WorkflowContext`;
  durable steps and SQL map to recorded effects; realtime maps to actor
  connections and events plus `durable.stream` SSE and subscriptions. The
  legacy `durable.workflow` package keeps old `WfCtx` runs on
  `durable.execution`.
- **Golem:** Start with [Golem mapping](golem-mapping.md). It maps the Blood for
  Golem book sections to `durable.actors`, `durable.stream`, and
  `durable.workflow`, and marks the SDK features that this library does not
  provide.
- **Durable Streams:** Read the [Durable streams guide](durable-streams.md).
  It maps protocol sections 4 through 13 and the upstream docs pages to the
  engine, HTTP server, client, and subscriptions. It also lists the included
  reader and writer helpers.
- **XState:** Read the [XState guide](xstate.md). It maps state machines,
  statecharts, actions, guards, actors, timers, and testing to the Blood core.
  Use JSON machines and JSON AST expressions, not JavaScript.

For API tables, use the package READMEs linked from the
[documentation hub](../README.md). For runnable code, see
[`examples/`](../../examples/main.blood) and the [recipes](recipes.md).

## What is outside the library

The contract records these boundaries. The guides repeat them near each mapped
topic so that a reader does not expect a hosted feature from a library call.

- **Hosted services:** `durable.host` ships an in-process actor HTTP API,
  webhook listener, journaled agent-turn runtime, and LLM helpers with direct
  and journaled tool loops. `durable.deploy` adds a local `golem.yaml`
  subset, plan/manifest CLI, and config-driven server. There is no hosted
  control plane, dashboard, deployment service, JWT issuance, per-actor
  policy engine, agent sandbox, or MCP client.
- **Concurrency and networking:** no built-in network actor mesh, TLS
  termination, stream-level authorization, or hosted rate limiting.
  `durable.stream` serves HTTP and SSE and provides `ws_serve` as a separate
  WebSocket bridge listener on `/ws/{stream-path}`. `durable.host` adds
  optional bearer token auth for actor and agent routes; the embedding server
  owns TLS, stream auth, and multi-tenant policy.
- **Storage:** per-actor SQLite lives in `durable.sql` on top of Blood's
  `sql`, `sql.sqlite`, and `bsqlite` packages. Actor state, engine snapshots,
  and streams stay file- or memory-backed. There is no ORM, connection pool,
  hosted SQL service, or Postgres/MySQL/Ignite layer.
- **JavaScript runtime:** XState expressions and guards are JSON AST values.
  There is no JavaScript evaluation, observables, framework adapter,
  inspector, SCXML, or `xstate/store`.
- **Golem SDK tooling:** no `golem` service and layer macros, generated HTTP
  endpoints, OpenAPI output, linear client types, `golem-blood` project
  generator, or hosted build/deploy service. `durable.deploy` and
  [`examples/golem`](../../examples/golem/README.md) provide a local
  `golem.yaml` subset and `plan`/`deploy`/`serve` CLI.
- **Durable Streams extras:** no CLI, proxy, state protocol, StreamDB, or
  StreamFS packages.

## Keep parity current

Run `blood test parity` after editing the contract. Use the workflow in
[`parity/README.md`](../../parity/README.md): check drift against upstream
versions, review changed surfaces, bump `sources[].version`, update symbols,
tests, notes, and keep `contract_version` compatible for additive changes.

For model checks, property tests, differential XState cases, and live HTTP
checks, read [Testing and verification](testing-and-verification.md) and
[`verification/README.md`](../../verification/README.md).
