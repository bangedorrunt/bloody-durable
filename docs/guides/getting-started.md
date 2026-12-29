# Getting started

This guide gets you from a fresh checkout to running the demos and choosing
the right package for a new feature.

## Prerequisites

- Blood 0.0.25 on `PATH` (the workspace pins `toolchain: "0.0.25"`; `blood toolchain install 0.0.25` and `blood toolchain use 0.0.25`).
- A checkout of `bangedorrunt/bloody-durable`.
- No Rust toolchain, C compiler, or FFI setup is required.

```sh
export PATH="$HOME/.blood/bin:$PATH"
cd bloody-durable
blood check
blood test
blood lint
blood run examples
blood run examples_rivet_live.main
```

`blood run examples` runs the stream, execution, workflow, actor, and xstate
demos, plus a loopback HTTP client/server round trip. `blood run
examples_rivet_live.main` runs the live Rivet actor and workflow check with
SQLite, cron, events, signals, and restarts.

To run the Durable Streams HTTP server:

```sh
blood build examples_server.main -o ./durable-server
./durable-server
# in another shell:
curl -N 'http://127.0.0.1:8080/demo?offset=now&live=sse'
```

To run the durable host server (actors, webhooks, agent turns, and streams):

```sh
blood build examples_host.main -o ./durable-host
./durable-host
# in another shell:
curl -X POST http://127.0.0.1:8081/actors/Counter/demo/call/add -d 3
```

To run the config-driven server:

```sh
blood build examples_golem.main -o ./golem
./golem plan examples/golem/golem.yaml
./golem deploy examples/golem/golem.yaml
./golem serve examples/golem/golem.yaml
# in another shell:
curl -X POST http://127.0.0.1:8081/actors/Counter/demo/call/add -d 3
```

The sample `golem.yaml` starts the actor HTTP API on `127.0.0.1:8081` and the
WebSocket bridge on `ws://127.0.0.1:8082/ws/{stream}`. See
[`durable/deploy`](../../durable/deploy/README.md) and
[`examples/golem`](../../examples/golem/README.md).

To run the golden-path durable actor (typed JSON state, durable step, restart
recovery, and approval wait):

```sh
blood build examples_golden_path.main -o ./golden-path
./golden-path
```

It writes under `.golden_path/` and resets that directory on each run. See
[`examples/golden_path`](../../examples/golden_path/README.md).

## Choose a package

`durable.actors` is the main model and follows Rivet Actors and Workflows.
Start there for stateful services, agents, approval flows, and workflows with
steps, sleeps, signals, SQL, and history.

Think in this order:

1. **Actor first.** One actor record per key owns state, SQLite, schedules,
   promises, and actions. If the job needs a long run, use workflow mode on
   the same actor.
2. **Record side effects.** Use `ctx.step`, SQL effects, or an idempotency key
   for external work. Handlers replay to the last saved effect. Workflow SQL
   saves a pending effect before running and is at least once across crashes.
3. **Let a host drive time.** Call `ActorRuntime.tick` or serve through
   `durable.host`, which ticks and loads persisted state for each route.
4. **Serve through a host seam.** `HostExchange` calls your `HostHandler`,
   provides workflow, queue, and session routes, and projects actor events into
   streams. Provide a `HostWorkflowHandler` layer for workflow code
   (`HostWorkflowHandler.Empty` when none) and a `ToolExecutor` layer for
   session tools; use `ToolExecutor.Empty` for chat.
5. **Use streams for transport and replay.** Actor events reach stream paths;
   use `durable.stream` for SSE, WebSocket, subscriptions, and long logs.
6. **Use the execution engine for custom workers.** `durable.execution` owns
   runs, leases, parks, and journals. Legacy `durable.workflow` and legacy
   agent runs sit on it.

Use the older `durable.workflow` package only for existing `WfCtx` code on
`durable.execution`.

| If the problem is... | Use | Start with |
| --- | --- | --- |
| A stateful service, agent, or approval flow that survives restarts | `durable.actors` | [Golden-path example](../../examples/golden_path/README.md), [Durable actors guide](durable-actors.md) |
| A workflow with named steps, sleeps, signals, SQL, retries, and history | `durable.actors` workflow mode | [Workflows guide](durable-workflows.md), [Rivet live example](../../examples/rivet_live/main.blood) |
| Existing `WfCtx` workflows over `durable.execution` | `durable.workflow` | [`durable.workflow`](../../durable/workflow/README.md) |
| An append-only log, event feed, replayable journal, SSE endpoint, WebSocket stream, or typed client | `durable.stream` | [Durable streams guide](durable-streams.md) |
| Durable agent session with tools, steering, child sessions, and stream proof | `durable.host` sessions | [Host services guide: agent sessions](host-services.md#agent-sessions) |
| Hosted actor HTTP routes, webhooks, bearer auth, journaled agent turns, or LLM helpers | `durable.host` | [Host services guide](host-services.md) |
| Per-actor SQLite databases or journaled SQL steps | `durable.sql` | [`durable.sql`](../../durable/sql/README.md) |
| `golem.yaml` config, deploy plan/manifest, or a config-driven server | `durable.deploy` | [`durable.deploy`](../../durable/deploy/README.md), [`examples/golem`](../../examples/golem/README.md) |
| Lower-level runs, leases, retries, parks, cron ticks, and journals | `durable.execution` | [Durable execution guide](durable-execution.md) |
| Finite modes, guards, parallel states, timers, or deterministic statechart actors | `xstate` | [XState guide](xstate.md) |
| Upstream tracking across Golem, Rivet Actors, Durable Streams, and XState | `parity` | [Parity contract](../../parity/README.md) |

The packages share storage primitives and serve distinct layers:

- `durable.actors` is the main model. It holds keys, parallel actions,
  lifecycle hooks, connections, events, schedules, cron, per-actor SQLite,
  snapshots, promises, durable retry, and actor workflows. A workflow is actor
  mode `run` and shares the actor key, state, vars, SQLite file, events, and
  schedules. File storage writes a bundle (`meta.json`, `events.json`,
  `records/`, `actors/` SQLite) and loads legacy `actors.json` snapshots.
  Pair it with `durable.host` to serve routes and `durable.deploy` for a
  config-driven server.
- `durable.workflow` is the legacy `WfCtx` layer on `durable.execution`. It
  keeps workflow definitions, replay, sleeps, signals, and sagas for old code.
- `durable.stream` is the append-only log and transport layer. It backs
  streams, journal streams, and the host WebSocket bridge.
- `durable.execution` holds lower-level runs, leases, fences, retries, parks,
  signals, cron, and journals. Use it directly for job control, or through
  `durable.workflow`.
- `durable.host` serves actor routes, webhooks, durable agent sessions, legacy
  agent turns, LLM helpers, and streams on one `HostExchange`; it depends on
  `durable.actors`, `durable.execution`, and `durable.stream`. It drives
  `ActorHost.tick`, drives due workflows, checks actor existence and auth for
  actor stream paths, projects actor events into streams, and needs a
  `HostWorkflowHandler` layer for workflows and a `ToolExecutor` layer for
  session tools.
- `durable.deploy` parses `golem.yaml`, builds deploy plans and manifests, and
  runs a config-driven server using `durable.host`, `durable.stream`, and
  `durable.actors`.
- `xstate` models statechart-shaped flows and can be driven by any of the
  above; it does not depend on the durable packages.
- `parity` records the sync contract and has no runtime dependency on the
  other packages.

## Compatibility

| If you use... | Start with |
| --- | --- |
| Rivet Actors docs and guides | [Rivet mapping](rivet-mapping.md) |
| Blood for Golem / Golem 1.6 actors | [Golem mapping](golem-mapping.md) |
| Durable Streams docs or protocol | [Durable streams guide](durable-streams.md) |
| Actor HTTP API, webhooks, or agent turns | [Host services guide](host-services.md) |
| XState statecharts and actors | [XState guide](xstate.md) |
| Parity status, surface list, and gaps | [Upstream docs parity](upstream-parity.md) |

## Minimal tour

### Durable actor

```blood
fn draft(input: str) -> Result<str, durable.actors.ActorError> {
    .Ok("order for ${input}")
}

fn handler(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    let summary: str = ctx.durable_step("draft", "Draft", ctx.input.clone(), draft)?
    ctx.set_state(summary.clone())
    .Ok(summary)
}

provide { std.sys.Clock.Live, std.sys.MemFs } {
    let rt: durable.actors.ActorRuntime = durable.actors.ActorRuntime.new_file("/var/lib/app/actors")
    let def: durable.actors.ActorDef = durable.actors.ActorDef.new("Order", "{}")
    let _ = durable.actors.ActorRuntime.define(
        mut rt, def, durable.actors.ActorBehavior.actions(handler))?
    let a: durable.actors.ActorRef = durable.actors.ActorRuntime.get_or_create(
        mut rt, "Order", ["order-1"], "2 widgets", 1000u64)?
    let result: durable.actors.ActorCallResult = durable.actors.ActorRef.action(
        a.clone(), mut rt, "draft", "2 widgets", 1000u64,
        durable.actors.CallOptions.default(), handler)?
}
```

Each completed durable step is a save point. The runtime persists the active
call and replays the handler until it returns or waits. For restart recovery
and an approval promise, see
[`examples/golden_path`](../../examples/golden_path/README.md). For keys,
lifecycle, connections, cron, and SQLite, read the
[Actors guide](durable-actors.md).

### Workflow actor

```blood
fn flow_run(mut ctx: durable.actors.WorkflowContext) -> Result<str, durable.actors.ActorError> {
    let first: str = ctx.step("greet", "world", draft)?
    ctx.sleep("pause", 1000u64)?
    .Ok("done:${first}")
}

fn flow_action(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    .Ok(ctx.state.clone())
}

provide { std.sys.Clock.Live, std.sys.MemFs } {
    let rt: durable.actors.ActorRuntime = durable.actors.ActorRuntime.new_memory()
    let def: durable.actors.ActorDef = durable.actors.ActorDef {
        actor_type: "GreetingFlow",
        initial_state: "new",
        workflow: true,
        ..durable.actors.ActorDef.default()
    }
    let _ = durable.actors.ActorRuntime.define(
        mut rt, def,
        durable.actors.ActorBehavior { run: flow_run, ..durable.actors.ActorBehavior.actions(flow_action) })?
    let a: durable.actors.ActorRef = durable.actors.ActorRuntime.get_or_create(
        mut rt, "GreetingFlow", ["flow-1"], "", 1000u64)?
    let started: durable.actors.ActorWorkflowHistory = durable.actors.ActorRuntime.start_workflow(
        mut rt, "GreetingFlow", a.actor_id.clone(), "", 1000u64)?
}
```

The workflow shares the actor key, state, vars, SQLite file, events, and
schedules. `tick` drives due sleep and retry times. For steps, signals,
retries, SQL effects, and history, read the
[Workflows guide](durable-workflows.md) and run
[`examples_rivet_live`](../../examples/rivet_live/main.blood).

### Agent session

An agent session is a durable actor of type `AgentSession`. Add an `AgentDef`
to `ActorHost.New` and provide `HostWorkflowHandler` plus a `ToolExecutor`
layer, then call
`POST /agents/{agent_id}/sessions/{session_id}/prompt` with an
`Idempotency-Key`. Repeat the same key to replay the stored reply; change the
input to get `409 history_diverged`. Use `/steer`, `/abort`, and `/children`
for steering, status, and child sessions. Read
[Host services guide: agent sessions](host-services.md#agent-sessions) for the
route table, `ToolExecutor` example, SQLite mirror, and stream event paths.

### Legacy workflow layer

```blood
fn step_ok(input: str) -> Result<str, str> {
    .Ok("out:${input}")
}

fn hello(mut ctx: durable.workflow.WfCtx) -> Result<str, str> {
    let a: str = ctx.step("greet", "world", step_ok)?
    let b: str = ctx.step("shout", a.clone(), step_ok)?
    .Ok("${a}|${b}")
}

let e: durable.execution.Engine = durable.execution.Engine.new_memory()
let def: durable.workflow.WorkflowDef = durable.workflow.workflow_def("hello".clone(), "".clone())
let res: durable.workflow.WorkflowResult = durable.workflow.run_workflow(
    mut e,
    def,
    "wf-1".clone(),
    "in".clone(),
    1000u64,
    hello,
)?
```

### Durable stream

```blood
let e: durable.stream.Engine = durable.stream.Engine.new_memory()
let _ = durable.stream.Engine.create(
    mut e,
    "events/a".clone(),
    durable.stream.CreateOptions {
        content_type: .Some("text/plain".clone()),
        ..durable.stream.CreateOptions.empty()
    },
    1000u64,
)?
let _ = durable.stream.Engine.append(
    mut e,
    "events/a".clone(),
    std.bytes.of_str("hello".clone()),
    durable.stream.AppendOptions {
        content_type: .Some("text/plain".clone()),
        ..durable.stream.AppendOptions.empty()
    },
    1001u64,
)?
let r: durable.stream.ReadOutcome = durable.stream.Engine.read(
    mut e,
    "events/a".clone(),
    durable.stream.ReadOptions.catch_up(.None),
    1002u64,
)?
```

### Durable execution

```blood
fn step_upper(input: str) -> Result<str, str> {
    .Ok("${input}!")
}

fn handler(mut ctx: durable.execution.RunCtx) -> Result<str, str> {
    let a: str = ctx.step("greet", "hello", step_upper)?
    let b: str = ctx.step("shout", a.clone(), step_upper)?
    .Ok("${a}|${b}")
}

let e: durable.execution.Engine = durable.execution.Engine.new_memory()
let rep: durable.execution.RunReport = durable.execution.execute_run(
    mut e,
    "run-1".clone(),
    1000u64,
    durable.execution.StartOptions.default(),
    .Fixed { delay_ms: 100u64 },
    handler,
)?
```

### XState machine

```blood
let m: xstate.Machine = xstate.machineFromJSON("""
{
  "id": "player",
  "initial": "stopped",
  "states": {
    "stopped": { "on": { "play": { "target": "playing" } } },
    "playing": { "on": { "pause": { "target": "paused" }, "stop": { "target": "stopped" } } },
    "paused": { "on": { "play": { "target": "playing" }, "stop": { "target": "stopped" } } }
  }
}
""")?

let out = m.initial(.Null)
let next = m.step(move out.state, xstate.Event.new("play"))
assert next.state.matches(m, "playing")
```

## Add the packages to another project

Workspace members can depend on the packages directly:

```blood
Dep { name: "durable.stream", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.execution", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.workflow", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.actors", caps: [.Clock, .Fs, .Stdio] }
Dep { name: "durable.host", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "durable.sql", caps: [.Clock, .Fs, .Stdio] }
Dep { name: "durable.deploy", caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio] }
Dep { name: "xstate" }
Dep { name: "parity" }
```

`durable.actors` declares `.Clock`, `.Fs`, and `.Stdio`. `parity` has no runtime
dependencies and is for tracking only.

For a Git dependency, pin a tag, branch, or revision and point at the package
directory:

```blood
Dep {
    name: "durable.workflow"
    source: .Git {
        url: "https://github.com/bangedorrunt/bloody-durable.git",
        rev: "0830e61915fb7c924122bb50d7811b9c94b4c958",
        path: "durable/workflow"
    }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
```

The durable packages depend on `http` from Blood's own packages. A consuming
package needs grants for that transitive tree; the root
[README](../../README.md#using-the-packages-from-another-project) has the
complete `Package` example with grants. After editing `package.blood`, run
`blood pkg lock` and `blood check`.

## Determinism and capabilities

- All engines take `now_ms` explicitly; they do not read the wall clock.
- In-memory engines and journals are available for tests; file-backed engines
  persist under a directory you choose.
- `durable.stream`, `durable.execution`, `durable.workflow`, and `durable.host`
  declare `.Clock`, `.Fs`, `.Net`, `.Process`, `.Random`, and `.Scheduler`
  capabilities. `durable.actors` declares `.Clock`, `.Fs`, and `.Stdio`;
  `durable.sql` declares `.Clock`, `.Fs`, and `.Stdio`; `durable.deploy` adds `.Env` and `.Stdio`;
  `xstate` is pure and needs no capabilities.
- HTTP server/client code needs the `http` capabilities and grants shown in
  the root README. The examples use `http.Call.Loopback` for socket-free tests.

## Next steps

- Read the package guide for the layer you are using.
- Copy a pattern from [Recipes](recipes.md).
- For compatibility with Rivet or Golem, read [Rivet mapping](rivet-mapping.md)
  or [Golem mapping](golem-mapping.md).
- For all four upstream guides and gaps, read
  [Upstream docs parity](upstream-parity.md).
- Before sending a change, run the checks in
  [Testing and verification](testing-and-verification.md).
