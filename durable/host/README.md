# durable.host

In-process HTTP host for durable actors, webhooks, durable agent sessions,
journaled agent turns, and Durable Streams. Built on Blood 0.0.25 with the
first-party `http` package.

Guides: [host services guide](../../docs/guides/host-services.md),
[durable actors guide](../../docs/guides/durable-actors.md),
[Golem mapping](../../docs/guides/golem-mapping.md), and
[upstream docs parity](../../docs/guides/upstream-parity.md).

## What it does

- **Actor HTTP API**: `HostExchange` serves `POST /actors/{type}/{id}/call/{method}`,
  `GET /actors/{type}/{id}`, `/history`, `/promises`, `POST /fork`,
  `DELETE /actors/{type}/{id}`, and `POST /__host/tick`. Workflow routes start,
  resume, inspect, signal, cancel, read history, and send queue messages.
  Read routes load persisted state; routes call `ActorHost.tick`, which also
  drives due workflows.
- **Webhook listener**: `POST /webhooks/{name}/{promise_id}` completes the
  promise, resumes the waiting actor, and returns the resumed call results.
- **Agent sessions**: `AgentSession` actors store messages, replay request ids,
  run an OpenAI-compatible model and tool loop through a `ToolExecutor` layer,
  accept steering, link child sessions, mirror turns to SQLite with a file
  root, and broadcast delta and message events. Routes:
  `POST /agents/{agent_id}/sessions/{session_id}/prompt` (`Idempotency-Key`),
  `/steer`, `/abort`, `/children`, and `GET .../sessions/{session_id}`.
- **Shared stream projection**: `HostExchange` projects actor events into
  `actors/{type}/{id}/events` and event-named streams with idempotent
  `Stream-Seq`. Actor-scoped stream routes `/actors/{type}/{id}/streams/...`
  require auth and an existing actor when auth is configured.
- **Legacy agent turns**: `POST /agents/{agent_id}/runs/{run_id}/turns/{turn}`
  calls an OpenAI-compatible chat completions endpoint and records the reply as
  a `durable.execution.Engine` effect. Replay returns the stored reply; changed
  input returns `409 history_diverged`.
- **Optional bearer auth**: `ActorHost.New(..., .Some(token))` requires
  `Authorization: Bearer <token>` on actor, session, and agent routes.
- **LLM helpers**: `llm_chat` with retries, `llm_structured<T>` JSON-schema
  output, `llm_tool_loop`, and `llm_journaled_tool_loop` over the same Engine
  journal and `http.Client` service.

## Files

| File | Role |
| --- | --- |
| `types.blood` | `HostError`, `AgentDef`, `AgentTurn`, `AgentTurnRecord`, `AgentRun`, `WebhookDelivery` |
| `host.blood` | `HostHandler`, `HostWorkflowHandler`, `ActorHost` services and layer, workflow/queue host operations, tick, fork/delete, projection cursor, event methods, model HTTP call |
| `http.blood` | `HostExchange` layer, host and session routes, actor stream auth/existence, event projection |
| `sessions.blood` | `ToolExecutor`, session snapshots/turns, `AgentSession` handler, steering, child spawn, SQLite turn mirror |
| `llm.blood` | `LlmMessage`, `LlmTool`, `LlmToolCall`, `LlmReply`, `LlmRetry`, `llm_backoff_ms`, `llm_chat`, `llm_structured`, `llm_tool_loop`, `llm_journaled_tool_loop` |
| `host_tests.blood` | Loopback tests for actor API, workflow and queue routes, webhooks, auth, tick/fork/delete, restart, stream projection, sessions, abort slots, and tools |
| `llm_tests.blood` | Six tests for backoff, structured output, retries, direct tool loop, and journaled replay |

## Quick start

```blood
layer AppHandler: durable.host.HostHandler {
    fn handle(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
        ctx.set_state(ctx.input.clone())
        .Ok(ctx.state.clone())
    }
}

provide {
    AppHandler,
    durable.host.ToolExecutor.Empty,
    durable.host.HostWorkflowHandler.Empty,
    durable.host.ActorHost.New("", "http://127.0.0.1:8081", [], .None),
    durable.host.HostExchange,
    durable.stream.DurableStreamsShared.New("", [7u8; 32], "http://127.0.0.1:8081"),
    std.tasks.Tasks = std.tasks.PoolTasks,
    http.Client.Live,
    std.sys.Clock.Live,
    std.sys.Fs.Live,
} {
    durable.host.ActorHost.register(durable.actors.ActorDef.new("Counter", "0"))?
    http.serve_exchange(8081u16, http.ServeOptions { tick_ms: .Some(5u64), drain_ms: 5000u64 })?
}
```

`ActorHost.New` needs `HostHandler, HostWorkflowHandler, ToolExecutor,
std.sys.Fs, std.sys.Clock, http.Client, std.tasks.Tasks`. Provide
`HostWorkflowHandler.Empty` when no workflow actors are registered, or a layer
with `run(mut ctx)` that dispatches `ctx.workflow`. Provide
`ToolExecutor.Empty` for chat-only agents or your own layer with `tools()` and
`execute(session_id, call)`.
`PoolTasks` (or another scheduler with `width() > 1`) lets `/abort` cancel an
in-flight model HTTP call; single-width schedulers stop at the next check.

A full runnable server is in
[`examples/host/main.blood`](../../examples/host/main.blood).

## Routes

| Route | Result |
| --- | --- |
| `POST /actors/{type}/{id}/call/{method}` | `200` call result, `202` queued or waiting, `409` blocked or refused, `422` other actor error |
| `GET /actors/{type}/{id}` | `200` `ActorView`, `404` missing |
| `GET /actors/{type}/{id}/history` | `200` `ActorHistory`, `404` missing |
| `GET /actors/{type}/{id}/promises` | `200` `Vec<PromiseRecord>` |
| `POST /actors/{type}/{id}/fork` | `200` fork result, or error |
| `DELETE /actors/{type}/{id}` | `200` delete result |
| `POST /__host/tick` | `200` tick counts; also resumes due workflows |
| `POST /actors/{type}/{id}/workflow` | `200` `ActorWorkflowHistory`; request body is workflow input |
| `POST /actors/{type}/{id}/workflow/resume` | `200` `ActorWorkflowHistory` |
| `GET /actors/{type}/{id}/workflow` | `200` `ActorWorkflowHistory` |
| `GET /actors/{type}/{id}/workflow/inspect` | `200` `WorkflowInspection` |
| `POST /actors/{type}/{id}/workflow/signals/{signal_id}` | `200` `ActorWorkflowHistory`; request body is the signal payload |
| `POST /actors/{type}/{id}/workflow/cancel` | `200` `ActorWorkflowHistory` |
| `POST /actors/{type}/{id}/queues/{queue}` | `202` `WorkflowQueueMessage`; wakes a workflow waiting on that queue |
| `POST /webhooks/{name}/{promise_id}` | `200` `WebhookDelivery`, `404` unknown promise |
| `GET /webhooks/{name}/{promise_id}` | `200` `PromiseRecord`, `404` unknown promise |
| `POST /agents/{agent_id}/sessions/{session_id}/prompt` | `200` `AgentSessionTurn`; `400` bad input; `401` auth; `409` `history_diverged` or `session_busy`; `502` session error |
| `POST /agents/{agent_id}/sessions/{session_id}/steer` | `200` `AgentSessionSnapshot` |
| `POST /agents/{agent_id}/sessions/{session_id}/abort` | `200` `AgentSessionSnapshot`, status `aborted`; cancels an in-flight model call on a multi-width scheduler and stops before the next round |
| `POST /agents/{agent_id}/sessions/{session_id}/children` | `200` child `AgentSessionTurn`, `400` bad JSON, `404` missing parent or agent |
| `GET /agents/{agent_id}/sessions/{session_id}` | `200` `AgentSessionSnapshot`, `404` missing session or agent |
| `POST /agents/{agent_id}/runs/{run_id}/turns/{turn}` | `200` `AgentTurn`, `400` bad turn, `401` auth, `409` turn limit/gap/divergence, `502` model error |
| `GET /agents/{agent_id}/runs/{run_id}` | `200` `AgentRun`, `404` unknown agent |
| Actor stream routes `/actors/{type}/{id}/streams/...` | Stream protocol response; `401` without bearer token when auth is set; `404` if the actor does not exist |

## Concurrency

Actor calls serialize on the host state mutex. Session prompts and legacy
agent turns lock it only for prepare and commit: model HTTP calls and session
tool execution run outside the lock, so `/abort`, `/steer`, and other actors
keep running during a slow model call.

## Storage

With a root, actors and sessions use the actor bundle
(`<root>/meta.json`, `<root>/events.json`, `<root>/records/<type>/<id>.json`,
and `<root>/actors/<type>/<id>.sqlite`). Session prompts also insert rows into
`session_turns` in the session actor database. Legacy agent journals live in
`<root>/agents`.

## Limits

- One `HostHandler` layer handles all actor types and methods. One
  `HostWorkflowHandler` layer handles all workflow actor types. One
  `ToolExecutor` layer handles all session tools. The host runs in one process;
  there is no network actor mesh, hosted control plane, JWT issuer, permission
  card system, or WASM sandbox, and actor density is not measured.
- Workflow SQL saves a pending effect before execution. A crash between
  execution and the result save repeats the statement, so workflow SQL is at
  least once.
- One optional bearer token guards actor, session, and agent routes. No JWT
  issuance, per-actor policy, tenant isolation, or custom CORS policy.
- Actor call input is the raw request body string. JSON fields are not
  extracted.
- Sessions run one prompt at a time; a second concurrent prompt returns
  `409 session_busy`. Abort sets a shared flag and updates the snapshot. A
  running prompt stops before its next model or tool round. When
  `std.tasks.Tasks.width() > 1` (for example `PoolTasks`), a watcher also
  cancels an in-flight model HTTP call through the task scope; a tool call
  already running finishes first. Single-width schedulers stop at the next
  check.
- Session state is bounded: 256 messages (system message preserved), 64 queued
  steers, 64 child links, and 64 request stamps. The abort registry holds at
  most 1024 active prompt slots and 1024 abort flags; adding a flag evicts an
  inactive flag first and never evicts an active prompt. The SQLite turn mirror
  keeps the newest 256 rows per session. New entries push out the oldest; a
  replay also repairs a missing SQLite mirror row.
- Host routes drain queued actor events in batches of 128 until the queue is
  empty or a projection fails.
- Legacy agent turns call one chat completions endpoint per turn. LLM helpers
  add retries, structured output, and tool loops, but there is no token
  streaming, MCP client, sandbox, code generator, or hosted control plane.
- Webhook routes use the unguessable promise id and do not require the bearer
  token.
- Actor-scoped stream paths require an existing actor and bearer auth when
  configured. Stream routes keep the worker body plan for offload.

## Testing

```sh
blood test durable.host
```

The tests cover actor calls, views, history, idempotency keys, errors, workflow
start/resume/signal/cancel/history/inspect routes, queue wake routes, webhook
completion and actor resume, bearer auth, tick/fork/delete, restart reload,
actor-scoped stream auth and projection, session replay/divergence/steer/abort/
child spawn/SQLite mirror/tool loop, session caps, abort slot caps and flag
pruning, replay mirror repair, multi-batch projection drain, and the LLM
helpers in `llm_tests.blood`.
