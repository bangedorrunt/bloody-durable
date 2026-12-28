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
```

`blood run examples` runs the stream, execution, workflow, actor, and xstate
demos, plus a loopback HTTP client/server round trip. The repository currently
has 483 tests across the seven packages.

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

## Choose a package

| If the problem is... | Use | Start with |
| --- | --- | --- |
| An append-only log, event feed, replayable journal, SSE endpoint, or webhook fan-out | `durable.stream` | [Durable streams guide](durable-streams.md) |
| A background job that must survive retries, crashes, leases, parks, or cron ticks | `durable.execution` | [Durable execution guide](durable-execution.md) |
| A multi-step business process with named steps, sleeps, signals, sagas, and history | `durable.workflow` | [Durable workflows guide](durable-workflows.md) |
| Addressable durable actors with Rivet call verbs, snapshots, promises, and retries | `durable.actors` | [Durable actors guide](durable-actors.md) |
| Hosted actor HTTP routes, webhooks, bearer auth, or journaled agent turns | `durable.host` | [Host services guide](host-services.md) |
| Finite modes, guards, parallel states, timers, or deterministic statechart actors | `xstate` | [XState guide](xstate.md) |
| Upstream tracking across Golem, Rivet Actors, Durable Streams, and XState | `parity` | [Parity contract](../../parity/README.md) |

The packages compose naturally:

- `durable.stream` is the storage and transport layer.
- `durable.execution` adds run state, leases, retries, journals, and recovery.
- `durable.workflow` is a workflow-shaped API over `durable.execution`.
- `durable.actors` is the Golem-shaped actor layer; pair it with
  `durable.stream` for reader/writer I/O.
- `durable.host` serves actor routes, webhooks, agent turns, and streams on one
  `HostExchange`; it depends on `durable.actors`, `durable.execution`, and
  `durable.stream`.
- `xstate` models statechart-shaped flows and can be driven by any of the
  above; it does not depend on the durable packages.
- `parity` records the sync contract and has no runtime dependency on the
  other packages.

## Coming from another platform

| If you use... | Start with |
| --- | --- |
| Rivet Actors docs and guides | [Rivet mapping](rivet-mapping.md) |
| Blood for Golem / Golem 1.6 actors | [Golem mapping](golem-mapping.md) |
| Durable Streams docs or protocol | [Durable streams guide](durable-streams.md) |
| Actor HTTP API, webhooks, or agent turns | [Host services guide](host-services.md) |
| XState statecharts and actors | [XState guide](xstate.md) |
| Parity status, surface list, and gaps | [Upstream docs parity](upstream-parity.md) |

## Minimal tour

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

### Durable workflow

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
Dep { name: "durable.actors", caps: [.Fs] }
Dep { name: "durable.host", caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
Dep { name: "xstate" }
Dep { name: "parity" }
```

`durable.actors` needs only `.Fs`. `parity` has no runtime dependencies and
is for tracking only.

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
  capabilities. `durable.actors` needs only `.Fs`. `xstate` is pure and needs
  no capabilities.
- HTTP server/client code needs the `http` capabilities and grants shown in
  the root README. The examples use `http.Call.Loopback` for socket-free tests.

## Next steps

- Read the package guide for the layer you are using.
- Copy a pattern from [Recipes](recipes.md).
- If you are coming from Rivet, read [Rivet mapping](rivet-mapping.md).
- If you are coming from Golem, read [Golem mapping](golem-mapping.md).
- For all four upstream guides and gaps, read
  [Upstream docs parity](upstream-parity.md).
- Before sending a change, run the checks in
  [Testing and verification](testing-and-verification.md).
