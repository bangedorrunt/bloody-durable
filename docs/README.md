# bloody-durable documentation

`bloody-durable` is a set of pure-Blood packages for durable streams, durable
execution, workflow orchestration, and statecharts. The packages are built on
Blood 0.0.21 and the first-party `http` package; there is no Rust, C, FFI, or
embedded JavaScript runtime.

## Start here

| I want to... | Read |
| --- | --- |
| Install the packages, run the workspace, and choose a package | [Getting started](guides/getting-started.md) |
| Build append-only streams, SSE endpoints, or a typed HTTP client | [Durable streams guide](guides/durable-streams.md) |
| Run durable jobs with retries, leases, parks, signals, cron, and recovery | [Durable execution guide](guides/durable-execution.md) |
| Write multi-step workflows with replay, sleeps, signals, and sagas | [Durable workflows guide](guides/durable-workflows.md) |
| Model state machines and deterministic actors in Blood | [XState guide](guides/xstate.md) |
| Translate Rivet concepts and guides to these packages | [Rivet mapping](guides/rivet-mapping.md) |
| Copy a pattern for approvals, cron, webhooks, SSE, or recovery | [Recipes](guides/recipes.md) |
| Understand tests, `pkg/verify` models, and mutation gates | [Testing and verification](guides/testing-and-verification.md) |

## Package references

- [`durable.stream`](../durable/stream/README.md) — Durable Streams protocol
  engine, HTTP server layers, typed client, subscriptions, and webhooks.
- [`durable.execution`](../durable/execution/README.md) — runs, leases,
  generation fences, retries, parks, signals, cron, journal, recovery, and
  the journaled-effect runtime.
- [`durable.workflow`](../durable/workflow/README.md) — workflow definitions,
  registry, `WfCtx`, replay, version/input pinning, saga rollback, history,
  and joins.
- [`xstate`](../xstate/README.md) — Blood-native XState v6 core: statechart
  engine, JSON machines, deterministic actor system, Mermaid export, and
  differential conformance tests.

## Skills

Repo-local agent skills live under [`skills/`](../skills/README.md). Each
skill is a short, task-oriented entry point that links back to the longer
guides:

- [`bloody-durable`](../skills/bloody-durable/SKILL.md) — choose the right
  package and follow the repository conventions.
- [`durable-stream`](../skills/durable-stream/SKILL.md) — streams, SSE,
  subscriptions, and the HTTP client/server.
- [`durable-execution`](../skills/durable-execution/SKILL.md) — durable runs,
  leases, retries, parks, cron, journal, and recovery.
- [`durable-workflow`](../skills/durable-workflow/SKILL.md) — workflow
  handlers, replay, signals, sagas, and history.
- [`xstate`](../skills/xstate/SKILL.md) — JSON machines, pure transitions,
  actors, timers, rejections, and Mermaid.

## Verification

From the repository root:

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood lint
blood run examples
```

Package-specific runs are also available:

```sh
blood test durable.stream
blood test durable.execution
blood test durable.workflow
blood test xstate
blood bench -k bench_
```

See [Testing and verification](guides/testing-and-verification.md) for what
each suite covers and how the `pkg/verify` models and mutation gates work.

## Relationship to Rivet

The API shapes and guides are informed by [Rivet's documentation](https://rivet.dev/docs/),
especially [actors and workflows](https://rivet.dev/docs/actors/workflows/)
and the [guides](https://rivet.dev/guides/). The implementation is adapted to
Blood: engines are deterministic and host-driven, time is passed in as
`now_ms`, storage is in-memory or file-backed, and there is no hosted control
plane or JavaScript runtime. See [Rivet mapping](guides/rivet-mapping.md) for
the concept-by-concept translation.
