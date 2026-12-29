# Host services

`durable.host` puts an HTTP face on durable actors, webhooks, durable agent
sessions, and journaled agent turns. It uses the same `http` server stack as
Durable Streams, so one `HostExchange` serves host routes and stream routes
together.

Upstream references: [Blood for Golem](https://golemcloud.github.io/blood-golem/)
host and web sections, and the [Golem mapping](golem-mapping.md). The contract
status lives in [`parity/contract.json`](../../parity/contract.json).

## Actor host layer

Define a `HostHandler` layer that dispatches actor methods, then provide it with
`ActorHost.New`:

```blood
namespace app

fn handler(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    if ctx.method == "add" {
        ctx.set_state(ctx.input.clone())
        return .Ok(ctx.state.clone())
    }
    .Ok(ctx.state.clone())
}

layer AppHandler: durable.host.HostHandler {
    fn handle(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
        handler(mut ctx)
    }
}

let seed: [u8; 32] = [7u8; 32]
let base: str = "http://127.0.0.1:8080"
provide {
    std.sys.Host,
    std.tasks.Tasks = std.tasks.PoolTasks,
    http.DnsLookup,
    AppHandler,
    durable.host.ToolExecutor.Empty,
    durable.host.HostWorkflowHandler.Empty,
    durable.stream.DurableStreamsShared.New("", seed, base.clone()),
    durable.stream.DurableStreamsWorker,
    durable.host.ActorHost.New("/var/lib/app", base, [], .None),
    http.Client.Live,
    http.Ticker.None,
    http.SseHub.None,
    http.PipeLane.None,
} {
    durable.host.ActorHost.register(durable.actors.ActorDef.new("Counter", "0"))?
    let pool: http.WorkerPool = http.WorkerPool.new(http.WorkerConfig {
        offload: http.OffloadOptions { max_in_flight: 32u64 },
        workers: 4u64,
        max_response_bytes: 0u64,
    })?
    defer pool.release()
    scope {
        let t_pool = fork { pool.run() }
        defer {
            pool.close()
            let _ = std.tasks.Task.join_ok<()>(move t_pool)
        }
        provide {
            durable.host.HostExchange,
            http.WorkerLane.FromPool(pool),
        } {
            http.serve_exchange(8080u16, http.ServeOptions { tick_ms: .Some(5u64), drain_ms: 5000u64 })?
        }
    }
}
```

`ActorHost.New(root, base_url, agents, auth_token)` keeps state in memory when
`root` is empty. With a root, actors and sessions use the actor bundle
(`meta.json`, `events.json`, `records/`, and `actors/` SQLite files), and agent
journals live in `<root>/agents`. `ActorHost.New` needs `HostHandler`,
`HostWorkflowHandler`, `ToolExecutor`, and `std.tasks.Tasks`. Use
`HostWorkflowHandler.Empty` when no workflow actors are registered, or a layer
that implements `run(mut ctx: WorkflowContext)`. Use `ToolExecutor.Empty` for
chat-only agents. Provide
`PoolTasks` (or another scheduler with `width() > 1`) so `/abort` can cancel an
in-flight model HTTP call. `auth_token` is `.None`
or `.Some(token)`. A set token requires `Authorization: Bearer <token>` on
`/actors/*` routes, session routes, and `/agents/*` routes. Webhook routes use
the unguessable promise id instead.

`HostExchange` calls `ActorHost.tick` before each host route. Host tick drives
legacy timers, schedules, cron jobs, and due workflows. The host also exposes
`POST /__host/tick` for an explicit scheduler loop. Read routes load persisted
state first, so views, workflow history, and session snapshots survive a
restart. Workflow progress events project to actor streams under
`actors/{type}/{id}/events` and event-named paths such as `workflow.step`.
`ActorHost.pending_events` and `mark_events_projected` own the stream
projection cursor.

## Routes

| Method and path | Behavior |
| --- | --- |
| `POST /actors/{type}/{id}/call/{method}` | Run or queue an actor call. The request body is the input string. `Idempotency-Key` sets the call key. Returns `200` with the call result, `202` while queued or waiting, `409` for blocked or refused calls, `422` for other handler errors, or a host error JSON body. |
| `GET /actors/{type}/{id}` | Return `ActorView` or `404`. |
| `GET /actors/{type}/{id}/history` | Return `ActorHistory` or `404`. |
| `GET /actors/{type}/{id}/promises` | Return the actor's `PromiseRecord` list, including webhook URLs. |
| `POST /webhooks/{name}/{promise_id}` | Complete a promise with the request body, resume the waiting actor, and return `{ "completed": true, "results": [...] }`. `404` when the promise id is unknown. |
| `GET /webhooks/{name}/{promise_id}` | Return the promise record or `404`. |
| `POST /__host/tick` | Run `ActorHost.tick` at the current time and return counts; also resumes due workflows. |
| `POST /actors/{type}/{id}/workflow` | Start or resume a workflow with the request body as input. Returns `ActorWorkflowHistory`. |
| `POST /actors/{type}/{id}/workflow/resume` | Resume a due or ready workflow. |
| `GET /actors/{type}/{id}/workflow` | Return `ActorWorkflowHistory` or `404`. |
| `GET /actors/{type}/{id}/workflow/inspect` | Return `WorkflowInspection` with history, signals, queue, and rollback data. |
| `POST /actors/{type}/{id}/workflow/signals/{signal_id}` | Deliver a signal with the request body as payload and wake the workflow. |
| `POST /actors/{type}/{id}/workflow/cancel` | Cancel an unfinished workflow. |
| `POST /actors/{type}/{id}/queues/{queue}` | Store a workflow queue message and wake a waiting workflow. Returns `202` with `WorkflowQueueMessage`. |
| `POST /actors/{type}/{id}/fork` | Fork the actor to the requested id or a generated phantom id. |
| `DELETE /actors/{type}/{id}` | Delete the actor record and its SQLite files. |
| `POST /agents/{agent_id}/runs/{run_id}/turns/{turn}` | Run or replay one legacy agent turn. The body is the user message. |
| `GET /agents/{agent_id}/runs/{run_id}` | Return the recorded turns of a legacy run. |
| `POST /agents/{agent_id}/sessions/{session_id}/prompt` | Run or replay one session turn. The body is the prompt text. `Idempotency-Key` sets the request id; the default is the input hash. A concurrent prompt for the same session returns `409 session_busy`. |
| `POST /agents/{agent_id}/sessions/{session_id}/steer` | Queue a steering message for the next prompt. The body is the message. |
| `POST /agents/{agent_id}/sessions/{session_id}/abort` | Set the session abort flag, mark the snapshot aborted, and return it. A running prompt stops before its next model or tool round, and cancels an in-flight model HTTP call when `std.tasks.Tasks.width() > 1`. |
| `POST /agents/{agent_id}/sessions/{session_id}/children` | Spawn or replay a child session from JSON `AgentSessionSpawn`. |
| `GET /agents/{agent_id}/sessions/{session_id}` | Return `AgentSessionSnapshot` or `404`. |
| Stream methods on `/*path` | Delegate to `durable.stream.exchange_handle`, including `/actors/{type}/{id}/streams/...` path mapping. Actor-scoped paths require an existing actor and pass bearer auth when configured. |

Host responses carry the same browser security and CORS headers as stream
responses. Error bodies are `{"code":"...","message":"..."}`. Host routes keep
the buffered body plan; stream routes use the worker body plan, so a
`http.WorkerPool` can offload SSE and long-poll while host routes run inline.

## Journaled agent turns

`AgentDef` describes an OpenAI-compatible chat endpoint:

| Field | Meaning |
| --- | --- |
| `name` | Agent id used in `/agents/{agent_id}/...` routes. |
| `model_url` | Full URL of the chat completions endpoint. |
| `model` | Model name sent in the request body. |
| `system_prompt` | Optional system message prepended to the conversation. |
| `max_turns` | Maximum allowed turn index plus one; `0` disables the limit. |
| `api_key` | Optional bearer token for the model endpoint. |

Each turn builds messages from the system prompt, the recorded earlier turns of
the run, and the new input. The host sends `POST model_url` with a JSON body
`{ "model": ..., "messages": [...] }` through `http.Client` and reads
`choices[0].message.content` from the reply.

A successful reply is stored as an `Engine` effect with key
`"<agent>/<run_id>"`, step `"turn:<n>"`, and an input hash. Repeating the same
turn and input returns the stored reply with `"replayed": true` and makes no
HTTP call. A changed input for a recorded turn returns `409 history_diverged`.
A missing earlier turn returns `409 run_gap`. A turn at or past `max_turns`
returns `409 turn_limit`. A failed model call returns `502` and records nothing,
so the same turn can be retried.

## Agent sessions

An agent session is a durable actor of type `AgentSession`. Its actor id is
`<agent_id>:<session_id>`. The actor stores the system message, user and
assistant messages, tool messages, queued steers, child links, and up to 64
request stamps. Session state is bounded: at most 256 messages (the system
message stays at the front), 64 queued steers, and 64 child links; new entries
push out the oldest. A repeated request id with the same input returns the
stored reply with `replayed: true` and makes no model call. A repeated request
id with different input returns `409 history_diverged`. A replay also rewrites
the SQLite `session_turns` row when the first mirror write failed.

A `ToolExecutor` layer supplies the model-visible tool list and runs one tool
call. It can use any service it needs, including `http.ClientStubCtrl` in tests.

```blood
layer AppTools: durable.host.ToolExecutor {
    fn tools() -> Vec<durable.host.LlmTool> {
        [durable.host.LlmTool.with_parameters(
            "lookup".clone(), "Look up a key".clone(),
            "{\"type\":\"object\",\"properties\":{\"key\":{\"type\":\"string\"}}}".clone())]
    }

    fn execute(session_id: str, call: durable.host.LlmToolCall) -> Result<str, durable.host.HostError> {
        let _ = session_id
        .Ok("value-for:${call.arguments}".clone())
    }
}
```

Provide `AppTools` in place of `ToolExecutor.Empty` in the host `provide`
block. Each prompt runs `llm_chat` until the model returns no tool call. Tool
rounds are bounded by `AgentDef.max_turns` (or 4 when zero). A failed tool call
or model error stores a failed turn, records a stamp, and broadcasts
`session.error`. Successful turns broadcast `session.delta` and
`session.message`.

Actor events project into streams on the same exchange. Each event goes to
`actors/<type>/<actor_id>/events` and to
`actors/<type>/<actor_id>/<event>` when the event name is not `events`. Host
routes drain queued actor events in batches of 128 until the queue is empty or
a projection fails. For a session, read
`/actors/AgentSession/<agent>:<session>/streams/events` or
`/streams/session.delta`. The event body is JSON with `seq`, `actor_type`,
`actor_id`, `event`, `payload`, `conn_id`, and `at_ms`. `Stream-Seq` uses a
zero-padded event sequence, so a repeated route call does not append the same
event twice.

A session runs one prompt at a time; a second prompt while one is in flight
returns `409 session_busy`. Steering queues a message for the next prompt.
Abort sets a shared flag and marks the snapshot `aborted`. A running prompt
checks the flag before each model call, after each model reply, and inside the
tool loop, then stops and records status `aborted`. When
`std.tasks.Tasks.width() > 1`, a watcher also cancels an in-flight model HTTP
call through the task scope. Tool calls already running finish first, and
single-width schedulers stop at the next check. A new prompt clears the flag
and includes any queued steers. Child spawn requires the parent session to
exist. It prompts the child agent, then links
`<child_agent>:<child_session>` into the parent `children` list. With a file
root, each prompt updates the `session_turns` table in the session actor
SQLite database and keeps the newest 256 rows. The host state mutex is not held
during model HTTP calls or tool execution.

## LLM helpers

`durable.host` also exports helpers over the same `AgentDef` and
`http.Client` services for callers that do not use the `/agents` route:

| Function | Behavior |
| --- | --- |
| `llm_chat(agent, messages, tools, retry)` | POST to the chat completions endpoint and parse `content`, `finish_reason`, and `tool_calls`. Retries failed calls up to `retry.max_attempts`. |
| `llm_structured<T>(agent, input, schema_name, schema_json, retry)` | Send `response_format: json_schema` with `strict: true` and decode `content` as `T` through `std.Json`. Retries failed calls and invalid JSON replies. Invalid schema JSON returns `invalid_schema`; a bad model reply after retries returns `structured_output`. |
| `llm_tool_loop(agent, messages, tools, max_rounds, retry, dispatch)` | Call the model until it returns no tool calls. Each tool call runs `dispatch(name, arguments)` and the result is added as a `tool` message. Stops with `tool_limit` after `max_rounds`; tool failures return `tool_error`. |
| `llm_journaled_tool_loop(mut engine, agent, run_id, input, tools, max_rounds, retry, now_ms, dispatch)` | Same loop, with each model round and tool result stored as a `durable.execution.Engine` effect under `<agent>/<run_id>`. Repeating the run replays replies and tool results without calling the model or `dispatch`; changed input returns `history_diverged`. |

`LlmMessage` has constructors `system`, `user`, `assistant`, and `tool`.
`LlmTool.new(name, description)` uses an empty object schema;
`LlmTool.with_parameters(name, description, parameters_json)` sets the JSON
schema. `llm_backoff_ms(attempt, retry)` computes the capped exponential delay
for callers that schedule their own retries. `LlmRetry` defaults to 3 attempts,
100 ms base delay, and 2000 ms cap.

```blood
let tools: Vec<durable.host.LlmTool> = [
    durable.host.LlmTool.new("lookup".clone(), "Read a value".clone()),
]
let answer: durable.host.LlmReply = durable.host.llm_tool_loop(
    agent.clone(),
    [durable.host.LlmMessage.user("find x".clone())],
    tools,
    4u64,
    durable.host.LlmRetry.new(3u64),
    |name: str, args: str| -> Result<str, str> { .Ok("value") },
)?
```

## Config-driven server and deploy

`durable.deploy` builds a server from a `golem.yaml` subset:
`name`, `listen`, `ws_port`, `storage`, `auth_token`, `actors[]`, and
`agents[]`. `run_cli` handles `plan`, `deploy [--dry-run]`, `serve`, and
`help`; `deploy` writes `<config_dir>/.golem/deploy.json`. `serve_app`
registers configured actor types, provides the generic actor handler
(`get`/`state`, `set`, `echo`, `add`, fallback state set), serves
`HostExchange` on `listen`, and starts `durable.stream.ws_serve(ws_port)` when
`ws_port` is not zero. The runnable binary is
[`examples/golem`](../../examples/golem/README.md):

```sh
blood build examples_golem.main -o ./golem
./golem plan examples/golem/golem.yaml
./golem deploy examples/golem/golem.yaml --dry-run
./golem deploy examples/golem/golem.yaml
./golem serve examples/golem/golem.yaml
```

See [`durable/deploy/README.md`](../../durable/deploy/README.md) for config
fields, defaults, manifest behavior, and limits.

Examples of the routes:

```sh
curl -X POST http://127.0.0.1:8081/actors/Counter/demo/call/add -d 3
curl http://127.0.0.1:8081/actors/Counter/demo
curl http://127.0.0.1:8081/actors/Counter/demo/history
curl http://127.0.0.1:8081/actors/Counter/demo/promises
curl -X POST http://127.0.0.1:8081/webhooks/counter/<promise_id> -d paid
curl -X POST http://127.0.0.1:8081/agents/echo/runs/r1/turns/0 -d 'hello'
curl http://127.0.0.1:8081/agents/echo/runs/r1
```

[`examples/host/main.blood`](../../examples/host/main.blood) runs this on
`127.0.0.1:8081` with a counter actor, a payment promise method, an `echo`
agent, and Durable Streams on the same exchange.

## Limits

- `ActorHost.New` takes one `HostHandler` for all actor types. Dispatch by
  `ctx.actor_type` and `ctx.method` inside the handler.
- Auth is one optional bearer token for all actor and agent routes. There is
  no JWT issuance, per-actor policy, tenant isolation, or custom CORS policy.
- Host routes have no OpenAPI document or generated typed clients.
- `POST /actors/.../call/...` passes the raw request body as the actor input
  string; JSON fields are not extracted.
- Agent sessions run one prompt at a time, return `409 session_busy` for a
  second concurrent prompt, and return one final reply. Deltas are event
  broadcasts, not token-by-token streaming. There is no MCP client, sandbox,
  code generator, or hosted deployment control plane.
- Session state is actor state JSON. It keeps at most 256 messages, 64 queued
  steers, 64 child links, and 64 request stamps. The SQLite mirror stores one
  row per prompt and needs a file root. The abort registry holds at most 1024
  active prompt slots and 1024 abort flags; adding a flag evicts an inactive
  flag first and never evicts an active prompt. Abort cancels an in-flight
  model HTTP call when `std.tasks.Tasks.width() > 1`; tool calls already running
  finish first, and single-width schedulers stop at the next check.
- Actor calls serialize on one host state mutex. Session prompts and legacy
  agent turns release it around model HTTP calls and tool execution.
- `ToolExecutor` is one global layer, not per agent. A tool call can mutate
  outside state; make tools idempotent if callers may retry a failed prompt.
- The legacy agent journal uses `durable.execution.Engine`, so it needs
  `std.sys.Fs` and `http.Client`.
- `auth_token` is compared as plain text and is not rate limited. Put TLS and
  TLS termination in front of the server.

## Testing

```sh
blood test durable.host
```

The tests cover actor calls, views, history, idempotency keys, errors,
webhook completion and actor resume, bearer auth, tick/fork/delete routes,
restart reload, agent sessions (replay, divergence, steering caps, abort, child
spawn, SQLite mirror repair, delta projection, multi-batch projection drain),
abort slot and flag caps, tool loops through `ToolExecutor`,
actor-scoped stream auth and existence checks, plus backoff, structured
output, retries, direct tool loops, and journaled tool replay in
`llm_tests.blood`.
