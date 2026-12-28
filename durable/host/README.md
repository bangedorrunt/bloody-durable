# durable.host

In-process HTTP host for durable actors, webhooks, journaled agent turns, and
Durable Streams. Built on Blood 0.0.25 with the first-party `http` package.

Guides: [host services guide](../../docs/guides/host-services.md),
[durable actors guide](../../docs/guides/durable-actors.md),
[Golem mapping](../../docs/guides/golem-mapping.md), and
[upstream docs parity](../../docs/guides/upstream-parity.md).

## What it does

- **Actor HTTP API**: `HostExchange` serves `POST /actors/{type}/{id}/call/{method}`,
  `GET /actors/{type}/{id}`, `/history`, and `/promises`.
- **Webhook listener**: `POST /webhooks/{name}/{promise_id}` completes the
  promise, resumes the waiting actor, and returns the resumed call results.
- **Agent turns**: `POST /agents/{agent_id}/runs/{run_id}/turns/{turn}` calls an
  OpenAI-compatible chat completions endpoint and records the reply as a
  `durable.execution.Engine` effect. Replay returns the stored reply; changed
  input returns `409 history_diverged`.
- **Optional bearer auth**: `ActorHost.New(..., .Some(token))` requires
  `Authorization: Bearer <token>` on actor and agent routes.
- **LLM helpers**: `llm_chat` with retries, `llm_structured<T>` JSON-schema
  output, `llm_tool_loop`, and `llm_journaled_tool_loop` over the same Engine
  journal and `http.Client` service.
- **Shared stream routes**: `HostExchange` delegates stream routes to
  `durable.stream.exchange_handle`, including
  `/actors/{type}/{id}/streams/...` path mapping, and keeps the worker body
  plan for offload through `http.WorkerPool`.

## Files

| File | Role |
| --- | --- |
| `types.blood` | `HostError`, `AgentDef`, `AgentTurn`, `AgentTurnRecord`, `AgentRun`, `WebhookDelivery` |
| `host.blood` | `HostHandler` and `ActorHost` services, the `ActorHost.New` layer, agent turn journal, and model HTTP call |
| `http.blood` | `HostExchange` `http.Exchange` layer with host routes and stream delegation |
| `llm.blood` | `LlmMessage`, `LlmTool`, `LlmToolCall`, `LlmReply`, `LlmRetry`, `llm_backoff_ms`, `llm_chat`, `llm_structured`, `llm_tool_loop`, `llm_journaled_tool_loop` |
| `host_tests.blood` | Five loopback tests for actor API, webhooks, auth, agent replay, and stream routes |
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
    durable.host.ActorHost.New("", "http://127.0.0.1:8081", [], .None),
    durable.host.HostExchange,
    durable.stream.DurableStreamsShared.New("", [7u8; 32], "http://127.0.0.1:8081"),
    http.Client.Live,
    std.sys.Clock.Live,
    std.sys.Fs.Live,
} {
    durable.host.ActorHost.register(durable.actors.ActorDef.new("Counter", "0"))?
    http.serve_exchange(8081u16, http.ServeOptions { tick_ms: .Some(5u64), drain_ms: 5000u64 })?
}
```

A full runnable server is in
[`examples/host/main.blood`](../../examples/host/main.blood).

## Routes

| Route | Result |
| --- | --- |
| `POST /actors/{type}/{id}/call/{method}` | `200` call result, `202` queued or waiting, `409` blocked or refused, `422` other actor error |
| `GET /actors/{type}/{id}` | `200` `ActorView`, `404` missing |
| `GET /actors/{type}/{id}/history` | `200` `ActorHistory`, `404` missing |
| `GET /actors/{type}/{id}/promises` | `200` `Vec<PromiseRecord>` |
| `POST /webhooks/{name}/{promise_id}` | `200` `WebhookDelivery`, `404` unknown promise |
| `GET /webhooks/{name}/{promise_id}` | `200` `PromiseRecord`, `404` unknown promise |
| `POST /agents/{agent_id}/runs/{run_id}/turns/{turn}` | `200` `AgentTurn`, `400` bad turn, `401` auth, `409` turn limit/gap/divergence, `502` model error |
| `GET /agents/{agent_id}/runs/{run_id}` | `200` `AgentRun`, `404` unknown agent |

## Limits

- One `HostHandler` layer handles all actor types and methods.
- One optional bearer token guards all actor and agent routes. No JWT
  issuance, per-actor policy, tenant isolation, or custom CORS policy.
- Actor call input is the raw request body string. JSON fields are not
  extracted.
- Agent turns call one chat completions endpoint per turn. LLM helpers add
  retries, structured output, and tool loops, but there is no streaming
  output, MCP client, sandbox, code generator, or hosted deployment control
  plane.
- Webhook routes use the unguessable promise id and do not require the bearer
  token.
- Actor-scoped stream paths map onto `actors/{type}/{id}/...` without checking
  that the actor exists.

## Testing

```sh
blood test durable.host
```

The 11 tests cover actor calls, views, history, idempotency keys, errors,
webhook completion and actor resume, bearer auth, agent turn replay and
divergence checks, actor-scoped stream routes, and the LLM helpers in
`llm_tests.blood`.
