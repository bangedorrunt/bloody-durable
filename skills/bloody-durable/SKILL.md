---
name: bloody-durable
description: Guides work in the bloody-durable Blood repository and its durable stream, execution, workflow, actor, host, SQL, deploy, and XState packages. Use when a task involves durable streams, durable jobs, workflow replay, sagas, cron, SSE, WebSockets, webhooks, actors, SQLite, host HTTP routes, LLM helpers, golem.yaml deploy, statecharts, or choosing between the Blood packages.
---

# bloody-durable

## Overview

`bloody-durable` is a pure-Blood library workspace with nine packages.
`durable.actors` is the main model with actor workflows (`ActorDef.workflow`); `durable.workflow` is the legacy layer on
`durable.execution`.

- `durable.stream` — append-only streams, HTTP/SSE server layers, typed
  client, subscriptions, and webhooks.
- `durable.execution` — runs, leases, generation fences, retries, parks,
  signals, cron, journal, recovery, and journaled effects.
- `durable.workflow` — workflow definitions, registry, `WfCtx`, replay,
  version/input pinning, saga rollback, history, and joins.
- `durable.actors` — main model: keyed actors, workflow mode, parallel
  actions, lifecycle, connections, events, schedules, cron with leases and
  timezones, per-actor SQLite effects, lazy fork, transactions, durable
  retry, read-only guards, snapshots, promises, and bounded bounds. File
  storage writes `meta.json`, `events.json`, and per-actor records under
  `records/`; legacy `actors.json` snapshots load.
- `durable.host` — HTTP host for actor routes, webhooks, durable
  `AgentSession` actors with a `ToolExecutor` layer, steering, abort, child
  sessions, SQLite turn mirror, stream projection, bearer auth, legacy
  journaled turns, LLM helpers, and shared Durable Streams routes.
- `durable.sql` — per-actor SQLite databases and journaled SQL steps on
  Blood's `sql`, `sql.sqlite`, and `bsqlite`.
- `durable.deploy` — `golem.yaml` config, deploy plan/manifest, CLI, and a
  config-driven actor/agent/stream/WebSocket server.
- `xstate` — Blood-native XState v6 core: JSON machines, pure transitions,
  deterministic actors, timers, rejections, and Mermaid.
- `parity` — versioned upstream sync contract for Golem, Rivet Actors,
  Durable Streams, and XState.

The package engines are deterministic libraries. Time is passed in as `now_ms`;
`durable.host` uses `std.sys.Clock.Live` only in its HTTP layer. There is no
hosted control plane, JavaScript runtime, or FFI.

## When to use

- When adding or changing code in this repository.
- When choosing which package fits a durable-job, stream, workflow, or
  statechart requirement.
- When reviewing Blood code that uses these packages.
- When writing docs, examples, tests, or skills for the repository.

**Do NOT use when:**

- The task is about JavaScript/TypeScript XState v5 rather than the Blood
  `xstate` package.
- The task needs a hosted Rivet service or a network actor mesh; this
  repository provides libraries, not a platform.

## Workflow

### 1. Orient in the repository

Read the root `README.md` and the package `README.md` for the area you are
changing. Check `workspace.blood`, `package.blood`, and `package.lock` before
adding dependencies or capabilities.

### 2. Choose the package

| Requirement | Package | Guide |
| --- | --- | --- |
| Append-only log, journal, SSE, webhooks, subscriptions | `durable.stream` | [`docs/guides/durable-streams.md`](../../docs/guides/durable-streams.md) |
| Durable job with leases, retries, parks, signals, cron, recovery | `durable.execution` | [`docs/guides/durable-execution.md`](../../docs/guides/durable-execution.md) |
| Named multi-step workflow with replay, sleeps, signals, saga, history | `durable.workflow` | [`docs/guides/durable-workflows.md`](../../docs/guides/durable-workflows.md) |
| Addressable actor with state, actions, SQLite, schedules, workflows, snapshots, promises | `durable.actors` | [`docs/guides/durable-actors.md`](../../docs/guides/durable-actors.md) |
| Durable agent session with tools, steering, child sessions, streamed events | `durable.host` sessions | [`docs/guides/host-services.md#agent-sessions`](../../docs/guides/host-services.md#agent-sessions) |
| Actor HTTP API, webhooks, bearer auth, tick, projection, legacy agent turns, LLM helpers | `durable.host` | [`docs/guides/host-services.md`](../../docs/guides/host-services.md) |
| Per-actor SQLite or journaled SQL steps | `durable.sql` | [`durable/sql/README.md`](../../durable/sql/README.md) |
| `golem.yaml`, deploy plan/manifest, or a config-driven server | `durable.deploy` | [`durable/deploy/README.md`](../../durable/deploy/README.md) |
| State machine, guards, parallel/history states, deterministic actors | `xstate` | [`docs/guides/xstate.md`](../../docs/guides/xstate.md) |

If the task is a workflow that also exposes live progress, use actor workflow
mode with `ctx.broadcast` and `HostExchange` projection or `durable.stream`.
If a statechart needs durable side effects, keep the model in `xstate` and
put effects in `durable.actors`.

### 3. Read the matching guide and skill

- Package skill: [`durable-stream`](../durable-stream/SKILL.md),
  [`durable-execution`](../durable-execution/SKILL.md),
  [`durable-workflow`](../durable-workflow/SKILL.md),
  [`durable-host`](../durable-host/SKILL.md),
  [`durable-deploy`](../durable-deploy/SKILL.md), or
  [`xstate`](../xstate/SKILL.md).
- Recipes: [`docs/guides/recipes.md`](../../docs/guides/recipes.md).
- Rivet translation: [`docs/guides/rivet-mapping.md`](../../docs/guides/rivet-mapping.md).

### 4. Implement with repository conventions

- Use pure Blood 0.0.25 syntax and existing package patterns. The workspace
  pins `toolchain: "0.0.25"` and `package.lock` tracks the v0.0.25 packages.
- Pass `now_ms` explicitly; never read the wall clock inside an engine.
- Keep `verify` test-only (`verify_tests.blood`); do not add it as a runtime
  dependency.
- Use `Engine.new_memory()` / `Journal.new_memory()` for tests and
  `Engine.new_file(root)` for persistence.
- Use `http.Call.Loopback` with `DurableStreamsApp`, or with
  `DurableStreamsShared.New` plus `DurableStreamsExchange`, for socket-free
  HTTP tests. For host tests, use `http.call_exchange` with `ActorHost.New`,
  `HostExchange`, `DurableStreamsShared.New`, `http.Client.Stub`,
  `ToolExecutor.Empty` (or a test `ToolExecutor` layer),
  `HostWorkflowHandler.Empty` (or a test workflow layer), `std.sys.Clock.Test`,
  and `std.sys.MemFs`.
- Preserve existing public API names and error codes unless the task is an
  intentional API change.

### 5. Verify

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood lint
blood run examples
```

For a focused change, run the package suite first (`blood test xstate`,
`blood test durable.workflow`, etc.), then the full suite. See
[`docs/guides/testing-and-verification.md`](../../docs/guides/testing-and-verification.md).

## Checklist

- [ ] The right package was chosen and its guide was read.
- [ ] Time is passed in as `now_ms`; no hidden wall-clock reads.
- [ ] Tests cover the behavior, including replay/retry/recovery where relevant.
- [ ] `verify` remains test-only.
- [ ] `blood check`, `blood test`, `blood lint`, and `blood run examples` pass.
- [ ] Docs and relative links are updated if public behavior changed.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Using `durable.execution` or legacy `durable.workflow` for new workflows | Use actor workflow mode (`ActorDef.workflow`, `ActorBehavior.run`) |
| Expecting `tick`, cron, schedules, or workflows to fire without a driver | Call `ActorRuntime.tick` or serve through `HostExchange` / `ActorHost.tick` |
| Missing `ToolExecutor` when wiring `ActorHost.New` | Provide `ToolExecutor.Empty` for chat or a custom `ToolExecutor` layer |
| Missing `HostWorkflowHandler` when wiring `ActorHost.New` | Provide `HostWorkflowHandler.Empty` for no workflows or a layer that runs them |
| Expecting abort to stop an in-flight prompt call | Abort marks the snapshot aborted; run one prompt at a time or add cooperative checks in your tools |
| Calling a step effect again on retry | Use `ctx.step` / `run_effect`; replay returns the recorded result |
| Reading the wall clock inside an engine | Pass `now_ms` from the caller |
| Adding `verify` as a runtime dependency | Keep it in `verify_tests.blood` as a test dependency |
| Treating `xstate` as a JavaScript runtime | Use JSON machines and the Blood expression AST |
| Using `DurableStreamsApp` for long-lived live SSE | Use `DurableStreamsShared.New`, `DurableStreamsWorker`, a `http.WorkerPool`, and `DurableStreamsExchange` with `http.serve_exchange` |
| Passing function pointers as layer params | Use a `HostHandler` layer and plain closure types; Blood 0.0.25 rejects function-pointer layer parameters that call services |
| Calling `ActorHost` from a model handler directly | Provide a `HostHandler` layer; `ActorHost.New` installs the actor system and the exchange routes calls through your layer |
