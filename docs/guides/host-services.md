# Host services

`durable.host` puts an HTTP face on durable actors, webhooks and journaled
agent turns. It uses the same `http` server stack as Durable Streams, so one
`HostExchange` serves host routes and stream routes together.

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
`root` is empty. With a root, actors persist in `<root>/actors.json` and agent
journals in `<root>/agents`. `auth_token` is `.None` or `.Some(token)`. A set
token requires `Authorization: Bearer <token>` on `/actors/*` routes and
`/agents/*` routes. Webhook routes use the unguessable promise id instead.

## Routes

| Method and path | Behavior |
| --- | --- |
| `POST /actors/{type}/{id}/call/{method}` | Run or queue an actor call. The request body is the input string. `Idempotency-Key` sets the call key. Returns `200` with the call result, `202` while queued or waiting, `409` for blocked or refused calls, `422` for other handler errors, or a host error JSON body. |
| `GET /actors/{type}/{id}` | Return `ActorView` or `404`. |
| `GET /actors/{type}/{id}/history` | Return `ActorHistory` or `404`. |
| `GET /actors/{type}/{id}/promises` | Return the actor's `PromiseRecord` list, including webhook URLs. |
| `POST /webhooks/{name}/{promise_id}` | Complete a promise with the request body, resume the waiting actor, and return `{ "completed": true, "results": [...] }`. `404` when the promise id is unknown. |
| `GET /webhooks/{name}/{promise_id}` | Return the promise record or `404`. |
| `POST /agents/{agent_id}/runs/{run_id}/turns/{turn}` | Run or replay one agent turn. The body is the user message. |
| `GET /agents/{agent_id}/runs/{run_id}` | Return the recorded turns of a run. |
| Stream methods on `/*path` | Delegate to `durable.stream.exchange_handle`, including `/actors/{type}/{id}/streams/...` path mapping. |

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
- Agent turns are one request and one reply per turn. The LLM helpers add
  retries, structured JSON output, and journaled or direct tool loops, but
  there is no streaming output, MCP client, sandbox, code generator, or
  hosted deployment control plane.
- The agent journal uses `durable.execution.Engine`, so it needs `std.sys.Fs`
  and `http.Client` but no other package.
- `auth_token` is compared as plain text and is not rate limited. Put TLS and
  TLS termination in front of the server.
- Actor-scoped stream paths map onto `actors/{type}/{id}/...` without checking
  that the actor exists.

## Testing

```sh
blood test durable.host
```

The 11 tests cover actor calls, views, history, idempotency keys, errors,
webhook completion and actor resume, bearer auth, agent turn replay and
divergence checks, actor-scoped stream routes on `HostExchange`, backoff,
structured output, retries, tool loops, and journaled tool replay in
`llm_tests.blood`.
