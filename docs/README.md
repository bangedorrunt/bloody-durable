# bloody-durable documentation

`bloody-durable` is a set of pure-Blood packages for durable streams, durable
execution, workflow orchestration, durable actors, host services, and
statecharts. The packages are built on Blood 0.0.25 and the first-party `http`
package; there is no Rust, C, FFI, or embedded JavaScript runtime.

## Start here

| I want to... | Read |
| --- | --- |
| Install the packages, run the workspace, and choose a package | [Getting started](guides/getting-started.md) |
| Build append-only streams, SSE endpoints, or a typed HTTP client | [Durable streams guide](guides/durable-streams.md) |
| Run durable jobs with retries, leases, parks, signals, cron, and recovery | [Durable execution guide](guides/durable-execution.md) |
| Write multi-step workflows with replay, sleeps, signals, and sagas | [Durable workflows guide](guides/durable-workflows.md) |
| Build Golem-shaped durable actors with Rivet verbs | [Durable actors guide](guides/durable-actors.md) |
| Serve actor HTTP routes, webhooks, and journaled agent turns | [Host services guide](guides/host-services.md) |
| Model state machines and deterministic actors in Blood | [XState guide](guides/xstate.md) |
| Translate Rivet docs and guides to these packages | [Rivet mapping](guides/rivet-mapping.md) |
| Translate Golem docs and guides to these packages | [Golem mapping](guides/golem-mapping.md) |
| Check upstream parity status, surfaces, and gaps | [Upstream docs parity](guides/upstream-parity.md) |
| Track pinned upstream versions and contract tests | [Parity contract](../parity/README.md) |
| Copy a pattern for approvals, cron, webhooks, SSE, or recovery | [Recipes](guides/recipes.md) |
| Understand tests, `pkg/verify` models, external checks, and mutation gates | [Testing and verification](guides/testing-and-verification.md) |

## Upstream guide parity

The four upstream projects map to local docs as follows:

| Upstream | Guide | Main local packages |
| --- | --- | --- |
| [Rivet Actors](https://rivet.dev/docs/actors/) and [Rivet guides](https://rivet.dev/guides/) | [Rivet mapping](guides/rivet-mapping.md) | `durable.actors`, `durable.workflow`, `durable.execution`, `durable.stream` |
| [Blood for Golem](https://golemcloud.github.io/blood-golem/) | [Golem mapping](guides/golem-mapping.md) | `durable.actors`, `durable.host`, `durable.stream`, `durable.workflow`, `durable.execution` |
| [Durable Streams](https://durablestreams.com/quickstart) and [protocol](https://github.com/durable-streams/durable-streams/blob/main/PROTOCOL.md) | [Durable streams guide](guides/durable-streams.md) | `durable.stream` |
| [XState](https://stately.ai/docs/xstate) | [XState guide](guides/xstate.md) | `xstate` |

Each guide states what maps to a local API, what differs, and what belongs to
a host server or hosted service. [Upstream docs parity](guides/upstream-parity.md)
lists all 21 tracked surfaces from `parity/contract.json`: 16 `full`, 5
`adapted`, 0 `not_hosted`, and 0 `missing`.

## Package references

- [`durable.stream`](../durable/stream/README.md) — Durable Streams protocol
  engine, HTTP server layers, typed client, subscriptions, webhooks, and
  Golem-shaped reader/writer.
- [`durable.execution`](../durable/execution/README.md) — runs, leases,
  generation fences, retries, parks, signals, cron, journal, recovery, and
  the journaled-effect runtime.
- [`durable.workflow`](../durable/workflow/README.md) — workflow definitions,
  registry, `WfCtx`, replay, version/input pinning, saga rollback, history,
  and joins.
- [`durable.actors`](../durable/actors/README.md) — Golem-shaped durable
  actors with Rivet call verbs, FIFO queues, replay, step save points,
  snapshots, promises, schedules, retries, forks and phantom ids.
- [`durable.host`](../durable/host/README.md) — HTTP host for actors,
  webhooks, journaled OpenAI-compatible agent turns, bearer auth, and shared
  Durable Streams routes.
- [`xstate`](../xstate/README.md) — Blood-native XState v6 core: statechart
  engine, JSON machines, deterministic actor system, Mermaid export, and
  differential conformance tests.
- [`parity`](../parity/README.md) — versioned sync contract for Golem, Rivet
  Actors, Durable Streams and XState.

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
blood test durable.actors
blood test durable.host
blood test parity
blood test xstate
blood bench -k bench_
```

See [Testing and verification](guides/testing-and-verification.md) for what
each suite covers and how the `pkg/verify` models and mutation gates work.
External Stately models, the XState trace conform check, the live HTTP
script, official Durable Streams conformance runs, and the live XState
differential harness live in [`verification/`](../verification/README.md).

## Relationship to upstream projects

The API shapes and guides follow four upstream docs sets: [Rivet](https://rivet.dev/docs/)
and [its guides](https://rivet.dev/guides/), [Blood for Golem](https://golemcloud.github.io/blood-golem/),
the [Durable Streams protocol](https://github.com/durable-streams/durable-streams/blob/main/PROTOCOL.md),
and [XState](https://stately.ai/docs/xstate). The implementation is adapted to
Blood: engines are deterministic and host-driven, time is passed in as
`now_ms`, storage is in memory or file-backed, and there is no hosted control
plane, JavaScript runtime, or network actor mesh. Each difference is recorded
in the contract and in the matching guide:

- [Rivet mapping](guides/rivet-mapping.md)
- [Golem mapping](guides/golem-mapping.md)
- [Durable streams guide](guides/durable-streams.md)
- [XState guide](guides/xstate.md)
- [Upstream docs parity](guides/upstream-parity.md)
