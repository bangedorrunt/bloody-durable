# Upstream docs parity

This repository tracks four upstream projects in
[`parity/contract.json`](../../parity/contract.json). The contract pins each
source, lists the local package and symbols for each surface, and records a
status. These guides turn the upstream docs and guides into Blood tasks.

| Upstream | Pinned reference | Local guide | Main packages |
| --- | --- | --- | --- |
| Golem | [Blood for Golem](https://golemcloud.github.io/blood-golem/) (`docs-2026-12-28`) | [Golem mapping](golem-mapping.md) | `durable.actors`, `durable.host`, `durable.stream`, `durable.sql`, `durable.deploy`, `durable.workflow`, `durable.execution` |
| Rivet Actors | [Rivet docs](https://rivet.dev/docs/actors/) (`docs-2026-12-28`) | [Rivet mapping](rivet-mapping.md) | `durable.actors`, `durable.workflow`, `durable.execution`, `durable.stream` |
| Durable Streams | [Durable Streams protocol](https://github.com/durable-streams/durable-streams) (`protocol-2026-12-28`) | [Durable streams guide](durable-streams.md) | `durable.stream` |
| XState | [XState docs](https://stately.ai/docs/xstate) (`6.0.0-beta.15`) | [XState guide](xstate.md) | `xstate` |

Contract version `1`, local version `0.4.0`, updated `2026-12-28`.

## Status values

| Status | Meaning |
| --- | --- |
| `full` | The local package covers the surface and has tests. |
| `adapted` | The local package has the behavior with a documented difference. |
| `not_hosted` | The upstream feature belongs to a hosted service, not this library. |
| `missing` | A known gap that needs work. |

The current contract has 25 surfaces: 16 `full`, 9 `adapted`, 0
`not_hosted`, and 0 `missing`. `parity/contract_tests.blood` checks parsing,
validation, fingerprint stability, drift, and malformed contracts.

## Live comparison

On 2026-12-28 the official
`@durable-streams/server-conformance-tests@0.3.7` suite ran against the Blood
server and the upstream `@durable-streams/server@0.3.9` reference server.
Each run passed 332 tests with 6 skipped (exit 0); the 6 skipped tests are the
opt-in reserved subscription API checks. Live `xstate@6.0.0-beta.15` ran the
176 cases in `xstate/conformance_tests.blood` and matched all 176. The Rivet,
Golem, Durable Streams, and XState docs were checked on the same date. See
[Testing and verification](testing-and-verification.md#live-comparison) for
tools, commands, and known limits.

## Surface map

| Surface | Upstream | Local package | Status | Local symbols and notes |
| --- | --- | --- | --- | --- |
| `actor.typed-service` | Golem | `durable.actors` | `full` | `ActorDef`, `CallOptions`, `Refined.validate`. Typed actor definitions and input constraints. |
| `actor.call-verbs` | Golem | `durable.actors` | `full` | `ActorSystem.call`, `action`, `send`, `cancel_call`. Rivet verbs over one-call-at-a-time FIFO actors. |
| `actor.idempotency` | Golem | `durable.actors` | `full` | `CallOptions.with_key`. Repeating a key returns the stored first result. |
| `actor.read-only-cache` | Golem | `durable.actors` | `full` | `CallOptions.read_only`, `READ_ONLY_SIDE_EFFECT`, `ActorSystem.revert`. Cache, TTL, invalidation, and side-effect blocking. |
| `actor.durable-steps` | Golem | `durable.actors` | `full` | `ActorCtx.host_call`, `durable_step`, `has_host_result`, `ActorSystem.recover`. Each completed step is a save point; the runtime suspends, persists and replays until the handler returns. An effect in flight at crash time repeats on recovery. |
| `actor.snapshots` | Golem | `durable.actors` | `full` | `ActorDef.snapshot_every`, `snapshot_every_ms`, `snapshot_now`, `restore_snapshot`. State is a JSON string stored in `actors.json`. |
| `actor.update-revert` | Golem | `durable.actors` | `full` | `update_actor`, `update_actor_replay`, `revert`. Update by snapshot or replay; restore the old record if replay fails or suspends. |
| `actor.fork` | Golem | `durable.actors` | `full` | `ActorSystem.fork`, `ActorFork`, `CallOptions.phantom_id`. A fork copies the record into a new id and marks it as a phantom; `phantom_id` routes calls to that fork. |
| `actor.retries` | Golem | `durable.actors` | `full` | `RetryPolicy`, `RetryWhen`, `RetryRule`, `ActorCtx.retry_with`, `retry_about`. |
| `actor.promises-webhooks` | Golem | `durable.actors` | `full` | `new_promise`, `await_promise`, `await_promise_until`, `complete_promise`, `HostExchange`. URLs are deterministic; `HostExchange` serves `POST /webhooks/{name}/{promise_id}` and resumes the waiting actor. |
| `actor.schedules` | Golem | `durable.actors` | `full` | `schedule_call`, `cancel_schedule`, `tick`. One-shot and recurring calls at explicit times. |
| `actor.sagas` | Golem | `durable.workflow` | `full` | `WfCtx.rollback_checkpoint`, `compensate`, `run_workflow_saga`. LIFO compensation lives in the workflow layer. |
| `streams.protocol` | Durable Streams | `durable.stream` | `full` | `Engine.create`, `append`, `read`, `sse_live_step`; HTTP server layers and client. Producers, forks, TTL, JSON mode, SSE, and subscriptions. |
| `streams.reader-writer` | Golem | `durable.stream` | `full` | `DurableReader`, `DurableWriter`, `HttpDurableReader`, `HttpDurableWriter`, `WriterConfig`, `ReaderConfig`. Engine and HTTP-backed batching, 1 MiB record and 4096 message limits, epoch bump, and sequence-gap repair. |
| `streams.subscriptions` | Durable Streams | `durable.stream` | `full` | `SubscriptionEngine`, `DurableStreamsApp`, `DurableStreamsExchange`. Glob stream sets, pull-wake leases, webhook signatures, JWKS. |
| `execution.leases-parks` | Rivet Actors | `durable.execution` | `full` | `Engine.claim`, `heartbeat`, `park_until`, `wake_checked`, `execute_run`. Leases, fences, parks, signals, cron, and journal recovery. |
| `xstate.core` | XState | `xstate` | `adapted` | `Machine.initial`, `step`, `check`, `machineFromJSON`, `NamedAction`. JSON AST expressions replace JavaScript. |
| `xstate.actors` | XState | `xstate` | `adapted` | `ActorSystem.spawn`, `send`, `advance`, `run`. Deterministic host-driven actors and virtual timers; no async actors or observables. |
| `streams.actor-http-endpoints` | Golem | `durable.stream` | `adapted` | `actor_stream_path`, `DurableStreamsExchange`, `HostExchange`. Paths `/actors/{type}/{id}/streams/...` map to stream path `actors/{type}/{id}/...`; actor existence is not checked. |
| `hosted.actor-http-api` | Golem | `durable.host` | `adapted` | `ActorHost`, `ActorHost.New`, `HostExchange`, `HostHandler`. Routes for call, view, history, promises and webhooks with optional bearer-token auth; no JWT issuance, per-actor policies, OpenAPI, or control plane. |
| `hosted.agent-runtime` | Golem | `durable.host` | `adapted` | `AgentDef`, `AgentTurn`, `AgentRun`, `HostExchange`. Journaled OpenAI-compatible chat turns with replay and input-divergence checks; no sandbox, code generator, or MCP client. |
| `actor.sqlite` | Golem | `durable.sql` | `adapted` | `actor_db_path`, `exec`, `exec_script`, `migrate`, `query`, `query_as`, `scalar_i64`, `scalar_text`, `step_exec`, `step_query`, `check`. Per-actor SQLite at `<root>/actors/<type>/<id>.sqlite` on Blood's `sql`, `sql.sqlite`, and `bsqlite`; no ORM, connection pool, or Postgres/MySQL/Ignite layer. |
| `streams.websocket-bridge` | Golem | `durable.stream` | `adapted` | `ws_serve`, `ws_stream_url`, `ws_request_stream_path`, `WsStreamConfig`, `http.WsConn`. Separate listener maps `/ws/{stream-path}` frames to stream append/read; no TLS or per-stream auth. |
| `hosted.llm-helpers` | Golem | `durable.host` | `adapted` | `llm_chat`, `llm_structured`, `llm_tool_loop`, `llm_journaled_tool_loop`, `LlmMessage`, `LlmTool`, `LlmReply`, `LlmRetry`. Retries, JSON-schema output, direct and journaled tool loops; no sandbox, MCP client, or model gateway. |
| `hosted.yaml-deploy` | Golem | `durable.deploy` | `adapted` | `AppConfig`, `parse_app_config`, `load_app_config`, `build_plan`, `apply_deploy`, `run_cli`, `serve_app`. `golem.yaml` subset, `plan`/`deploy`/`serve`, `.golem/deploy.json` manifest, config-driven server and WebSocket bridge; no `golem-blood` generator, hosted control plane, or OpenAPI. |

## Use these guides in place of upstream docs

- **Rivet:** Start with [Rivet mapping](rivet-mapping.md). It maps the actor
  docs pages and the guide topics to Blood equivalents. Actions map to
  `durable.actors`; workflows map to `durable.workflow`; durable steps map to
  journaled effects; realtime maps to `durable.stream` SSE and subscriptions.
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
