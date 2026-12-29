# bloody-durable documentation

`bloody-durable` is a set of pure-Blood packages for durable actors and
workflows. `durable.actors` is the main model and follows Rivet Actors and
Workflows: keyed actors, parallel actions, lifecycle hooks, connections and
events, schedules, cron, per-actor SQLite, and actor workflows in one runtime.
Golem ideas add snapshots, fork, retries, promises, read-only caches, and
sagas. Streams, HTTP hosting, LLM helpers, and deployment tools support the
runtime. The legacy `durable.workflow` package keeps old `WfCtx` code.

The packages run on Blood 0.0.25 and the first-party `http` package. There is
no Rust, C, FFI, or embedded JavaScript runtime.

## Start here

| I want to... | Read |
| --- | --- |
| Start with one actor: state, durable step, restart recovery, approval wait | [Golden-path example](../examples/golden_path/README.md) |
| Build a stateful service or agent with keys, actions, lifecycle, events, cron, and promises | [Actors guide](guides/durable-actors.md) |
| Write a workflow with steps, sleeps, signals, SQL, retries, and history | [Workflows guide](guides/durable-workflows.md) and [Rivet live example](../examples/rivet_live/main.blood) |
| Keep existing `WfCtx` workflows over `durable.execution` | [`durable.workflow`](../durable/workflow/README.md) |
| Build an append-only log, SSE feed, WebSocket stream, or typed HTTP client | [Durable streams guide](guides/durable-streams.md) |
| Serve actor HTTP routes, webhooks, agent sessions with tools, or LLM helpers | [Host services guide](guides/host-services.md) |
| Store actor data in per-actor SQLite with journaled steps | [`durable.sql`](../durable/sql/README.md) |
| Configure a server with `golem.yaml` and deploy commands | [`durable.deploy`](../durable/deploy/README.md), [`examples/golem`](../examples/golem/README.md) |
| Use runs, leases, retries, parks, signals, cron, and journals directly | [Durable execution guide](guides/durable-execution.md) |
| Model state machines and deterministic actors in Blood | [XState guide](guides/xstate.md) |
| Copy a pattern for approvals, workflows, cron, SSE, webhooks, or recovery | [Recipes](guides/recipes.md) |
| Understand tests, `pkg/verify` models, external checks, and mutation gates | [Testing and verification](guides/testing-and-verification.md) |
| Install the packages, run the workspace, and choose a package | [Getting started](guides/getting-started.md) |

## Package references

- [`durable.actors`](../durable/actors/README.md) — main runtime: Rivet actors
  and workflows with keys, parallel actions, lifecycle, connections, events,
  cron, SQLite, snapshots, promises, retries, fork, and phantom ids.
- [`durable.workflow`](../durable/workflow/README.md) — legacy `WfCtx`
  workflow layer over `durable.execution` for existing code.
- [`durable.stream`](../durable/stream/README.md) — Durable Streams protocol
  engine, HTTP server layers, typed client, subscriptions, webhooks, and
  stream reader/writer helpers.
- [`durable.host`](../durable/host/README.md) — HTTP host for actors,
  webhooks, durable agent sessions with tools and child sessions, journaled
  OpenAI-compatible agent turns, LLM helpers, actor event projection, bearer
  auth, and shared Durable Streams routes.
- [`durable.sql`](../durable/sql/README.md) — per-actor SQLite databases and
  journaled SQL steps on Blood's `sql`, `sql.sqlite`, and `bsqlite`.
- [`durable.deploy`](../durable/deploy/README.md) — `golem.yaml` parsing,
  deploy plan and manifest, CLI, and config-driven actor/agent/stream server.
- [`durable.execution`](../durable/execution/README.md) — lower-level runs,
  leases, generation fences, retries, parks, signals, cron, journal,
  recovery, and the journaled-effect runtime.
- [`xstate`](../xstate/README.md) — Blood-native XState v6 core: statechart
  engine, JSON machines, deterministic actor system, Mermaid export, and
  differential conformance tests.
- [`parity`](../parity/README.md) — versioned sync contract for Golem, Rivet
  Actors, Durable Streams, and XState.

## Compatibility

The API shapes and guides follow four upstream docs sets: [Rivet](https://rivet.dev/docs/)
and [its guides](https://rivet.dev/guides/), [Blood for Golem](https://golemcloud.github.io/blood-golem/),
the [Durable Streams protocol](https://github.com/durable-streams/durable-streams/blob/main/PROTOCOL.md),
and [XState](https://stately.ai/docs/xstate).

The implementation is adapted to Blood. Engines are deterministic and
host-driven, time is passed in as `now_ms`, and storage is in memory or local
files. Rivet actor workflows run as actor mode `run` and share actor keys,
SQLite, actions, state, events, and schedules. The legacy `durable.workflow`
package stays on `durable.execution` for old code. There is no WASM isolation,
per-actor permission model, hosted control plane, JavaScript runtime, or
network actor mesh.

| Upstream | Guide | Main local packages |
| --- | --- | --- |
| [Rivet Actors](https://rivet.dev/docs/actors/) and [Rivet guides](https://rivet.dev/guides/) | [Rivet mapping](guides/rivet-mapping.md) | `durable.actors`, `durable.execution`, `durable.stream` |
| [Blood for Golem](https://golemcloud.github.io/blood-golem/) | [Golem mapping](guides/golem-mapping.md) | `durable.actors`, `durable.host`, `durable.sql`, `durable.deploy`, `durable.stream`, `durable.workflow`, `durable.execution` |
| [Durable Streams](https://durablestreams.com/quickstart) and [protocol](https://github.com/durable-streams/durable-streams/blob/main/PROTOCOL.md) | [Durable streams guide](guides/durable-streams.md) | `durable.stream` |
| [XState](https://stately.ai/docs/xstate) | [XState guide](guides/xstate.md) | `xstate` |

[Upstream docs parity](guides/upstream-parity.md) lists all 33 tracked surfaces
from `parity/contract.json`: 23 `full`, 10 `adapted`, 0 `not_hosted`, and 0
`missing`. Each mapping state says what maps to a local API, what differs,
and what belongs to a host server or hosted service.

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
- [`durable-host`](../skills/durable-host/SKILL.md) — actor HTTP routes,
  webhooks, journaled agent turns, LLM helpers, and shared stream routes.
- [`durable-deploy`](../skills/durable-deploy/SKILL.md) — `golem.yaml` config,
  deploy plan and manifest, CLI, and the config-driven server.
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
blood test durable.actors
blood run examples_rivet_live.main
blood test durable.workflow
blood test durable.stream
blood test durable.execution
blood test durable.host
blood test durable.sql
blood test durable.deploy
blood test parity
blood test xstate
blood bench -k bench_
```

See [Testing and verification](guides/testing-and-verification.md) for what
each suite covers and how the `pkg/verify` models and mutation gates work.
External Stately models, the XState trace conform check, the live HTTP
script, official Durable Streams conformance runs, and the live XState
differential harness live in [`verification/`](../verification/README.md).
