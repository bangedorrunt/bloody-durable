---
name: durable-host
description: Serves actors over HTTP, completes actor webhooks, records journaled agent turns, runs LLM helpers, and shares a Durable Streams exchange with the bloody-durable durable.host package. Use when a task involves HostHandler, ActorHost, HostExchange, /actors routes, webhook completion, AgentDef, agent run journals, llm_chat, llm_structured, llm_tool_loop, llm_journaled_tool_loop, bearer tokens, or combining host and stream routes.
---

# durable-host

## Overview

The `durable.host` package is the in-process HTTP face for `durable.actors`.
It provides a `HostHandler` service layer, an `ActorHost` service that holds
actor state and agent journals, and a `HostExchange` `http.Exchange` layer that
serves host routes and delegates stream routes to `durable.stream`.

Read the complete guide at [`docs/guides/host-services.md`](../../docs/guides/host-services.md),
the API notes at [`durable/host/README.md`](../../durable/host/README.md), and
the runnable server at [`examples/host/main.blood`](../../examples/host/main.blood).

## Use it when

- A task needs HTTP routes for actor calls, actor views, history, or promises.
- A webhook should complete a promise and resume a waiting actor.
- An OpenAI-compatible chat model should run as a journaled agent turn with
  replay and divergence checks, or through `llm_chat`, `llm_structured<T>`,
  `llm_tool_loop`, or `llm_journaled_tool_loop`.
- One exchange must serve actor routes, agent routes, webhooks, and Durable
  Streams (including `/actors/{type}/{id}/streams/...` paths).

**Do NOT use when:**

- You need JWT issuance, per-actor policies, OpenAPI, a sandbox, MCP, or a
  hosted deployment control plane; those are outside this package.
- You need only an actor library without HTTP; use `durable.actors` directly.
- You need only Durable Streams without actor routes; use `durable.stream`.

## Workflow

### 1. Define the handler layer

Implement `durable.host.HostHandler` with a plain Blood handler for all actor
types and methods:

```blood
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
```

Do not pass function pointers as layer parameters on Blood 0.0.25; use this
service-layer pattern.

### 2. Provide the host and exchange

```blood
provide {
    AppHandler,
    durable.host.ToolExecutor.Empty,
    durable.host.HostWorkflowHandler.Empty,
    durable.host.ActorHost.New("/var/lib/app", "http://127.0.0.1:8081", [], .None),
    durable.host.HostExchange,
    durable.stream.DurableStreamsShared.New("", seed, "http://127.0.0.1:8081"),
    durable.stream.DurableStreamsWorker,
    http.Client.Live,
    http.Ticker.None,
    http.SseHub.None,
    http.PipeLane.None,
    http.WorkerLane.FromPool(pool),
} {
    durable.host.ActorHost.register(durable.actors.ActorDef.new("Counter", "0"))?
    http.serve_exchange(8081u16, http.ServeOptions { tick_ms: .Some(5u64), drain_ms: 5000u64 })?
}
```

`ActorHost.New(root, base_url, agents, auth_token)` takes `root = ""` for
in-memory state, a base URL for webhook URLs, a `Vec<AgentDef>`, and
`.None` or `.Some(token)`. Provide `HostWorkflowHandler` for workflow actors
(`HostWorkflowHandler.Empty` when none are registered). A token requires
`Authorization: Bearer <token>` on `/actors/*` and `/agents/*`; webhooks use
the unguessable promise id.

### 3. Routes and status codes

- `POST /actors/{type}/{id}/call/{method}` — `200` result, `202` queued or
  waiting, `409` blocked or refused, `422` other actor error.
- `GET /actors/{type}/{id}` and `/history` — `200` or `404`.
- `POST /actors/{type}/{id}/workflow`, `/workflow/resume`,
  `/workflow/signals/{signal_id}`, `/workflow/cancel`, and
  `/queues/{queue}`; `GET /workflow` and `/workflow/inspect` — workflow
  history and inspection.
- `GET /actors/{type}/{id}/promises` — `200` list with webhook URLs.
- `POST /webhooks/{name}/{promise_id}` — complete promise and resume actor;
  `200` with `{ "completed": true, "results": [...] }` or `404`.
- `GET /webhooks/{name}/{promise_id}` — `200` promise record or `404`.
- `POST /agents/{agent_id}/runs/{run_id}/turns/{turn}` — `200` with
  `replayed` false or true; `400 invalid_turn`; `409 history_diverged`,
  `run_gap`, or `turn_limit`; `502` model error with nothing recorded.
- `GET /agents/{agent_id}/runs/{run_id}` — recorded turns or `404`.
- Streams on `/*path` delegate to `durable.stream.exchange_handle`, including
  `/actors/{type}/{id}/streams/{path}` → `actors/{type}/{id}/{path}`.

### 4. Agent turns

Each `AgentDef` holds `name`, `model_url`, `model`, `system_prompt`,
`max_turns`, and `api_key`. A turn posts `{ "model": ..., "messages": [...] }`
to `model_url` through `http.Client`, reads
`choices[0].message.content`, and stores it as an `Engine` effect keyed
`"<agent>/<run_id>"` at step `"turn:<n>"`. The same turn and input replays
without an HTTP call.

### 5. LLM helpers

- `llm_chat(agent, messages, tools, retry)` posts to the chat completions
  endpoint and parses content and tool calls, retrying up to
  `LlmRetry.max_attempts`.
- `llm_structured<T>(agent, input, schema_name, schema_json, retry)` sends
  `response_format: json_schema` with strict mode and decodes `T`; invalid
  schema JSON returns `invalid_schema`.
- `llm_tool_loop(agent, messages, tools, max_rounds, retry, dispatch)` runs
  each tool call and adds a `tool` message until the model stops; tool errors
  return `tool_error`, and too many rounds return `tool_limit`.
- `llm_journaled_tool_loop(mut engine, agent, run_id, input, tools,
  max_rounds, retry, now_ms, dispatch)` records model rounds and tool results
  as Engine effects under `<agent>/<run_id>`; replay skips the model and
  dispatch, and changed input returns `history_diverged`.

### 6. Verify

```sh
blood check
blood test durable.host
blood test durable.actors
blood test durable.stream
blood test
blood lint
blood build examples_host.main -o /tmp/bloody_host_test
```

For socket-free host tests, use `http.call_exchange` with `ActorHost.New`,
`HostExchange`, `DurableStreamsShared.New`, `http.Client.Stub`,
`std.sys.Clock.Test`, and `std.sys.MemFs`, as in
[`durable/host/host_tests.blood`](../../durable/host/host_tests.blood).

## Checklist

- [ ] Actor methods dispatch by `ctx.actor_type` and `ctx.method` inside one
      `HostHandler` layer.
- [ ] Auth token supplied if actor and agent routes are exposed.
- [ ] Agent model URL points at a reachable OpenAI-compatible endpoint.
- [ ] Stream routes share `DurableStreamsShared` and the worker body plan.
- [ ] `blood check`, `blood test durable.host`, `blood lint`, and a build of
      `examples_host` pass.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Passing a handler function pointer to a layer | Implement `HostHandler` as a layer |
| Calling `ActorHost` ops without providing `HostHandler` | Provide the custom layer that implements it |
| Expecting webhook routes to require the bearer token | Webhook routes rely on the unguessable promise id; actor and agent routes use the token |
| Expecting actor-scoped stream paths to check actor existence | Create the actor first if needed; the alias only rewrites the path |
| Retrying a failed model call expecting a cached error | Failed model calls record nothing; retry the same turn |
