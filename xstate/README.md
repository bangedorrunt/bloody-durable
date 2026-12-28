# xstate (Blood)

A Blood-native port of the core XState v6 statechart semantics: a pure statechart engine, JSON machine definitions, a deterministic host-driven actor system, `verify` model integration, and Mermaid export.

The package is deliberately scoped to the pure core. It does not embed a JavaScript runtime, observables, framework adapters, the inspector, the codemod, SCXML, or `xstate/store`. Expressions and guards are JSON AST values evaluated by the Blood engine rather than JavaScript functions.

Full guide: [`docs/guides/xstate.md`](../docs/guides/xstate.md).
Parity overview: [upstream docs parity](../docs/guides/upstream-parity.md).
Agent skill: [`skills/xstate/SKILL.md`](../skills/xstate/SKILL.md).

## Layout

| File | Purpose |
| --- | --- |
| `xstate.blood` | Core types (`Event`, `Expr`, `Guard`, `Action`, `Effect`, machine config types), expression/guard evaluation, context helpers |
| `machine.blood` | Compiles a `MachineConfig` into a `Machine` with resolved targets, history, `after`/`timeout`, `invoke`, `onDone`, `onError`, `choice`, and `route` transitions |
| `engine.blood` | Transition selection and conflict resolution, rejections, exit/entry domains, history recording, microsteps/macrosteps, `Machine.initial`, `Machine.step`, `Machine.check`, `Machine.can`, `Machine.matches`, `Machine.to_mermaid` |
| `json.blood` | `machineFromJSON` / `machineToJSON` and JSON parsers for states, transitions, guards, actions, expressions, delays, `after`, `timeout`, `invoke`, and `choice` |
| `actor.blood` | Deterministic `ActorSystem`: machine registry, spawn/invoke, mailboxes, timers, `sendTo`, `emit`, `stop`, execution/log records, virtual clock |
| `verify_tests.blood` | Test-only `MachineModel` implementing `verify.Model<ModelState, Event>` and `verify.Named<Event>`, plus exploration, input, and Mermaid tests |

## Quick start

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

### Actor system

```blood
let sys = xstate.ActorSystem.new()
sys.register("main", move m)
let root: u64 = sys.spawn("main", .Null)?
sys.send(root, xstate.Event.new("play"))
assert sys.run()
assert sys.value(root) == std.json.Value.parse("""
"playing"
""")?
```

`ActorSystem` is deterministic and host-driven: `run()` drains mailboxes until idle, and `advance(ms)` moves the virtual clock and fires due timers in order (including timers scheduled by earlier timers). Effects are recorded (`executed`, `emitted`, `logs`, timers) rather than dispatched to external runtimes.

### Verify integration

`verify_tests.blood` defines a `MachineModel` in `xstate.tests` implementing
`verify.Model<ModelState, Event>` and `verify.Named<Event>`, plus a
`MachineSut` conformance SUT over the real `Machine.step`. The package
declares `verify` as a test dependency, so consumers do not need it at
runtime. The tests explore a breaker machine, conform the model to the real
engine, catch 3 planted model bugs with `verify.breaks`, reject broken SUTs,
check input-driven initial snapshots, render Mermaid, and compare random
event traces against an independent breaker reference model.

## JSON machine format

The JSON format follows XState v6 machine configuration closely:

- `id`, `initial`, `context`, `output`, `version`, `options.maxIterations`
- `states`: nested compound, parallel, final, history, and choice states. History states require a non-empty `target`; `history: true | "shallow" | "deep"` is accepted. A state with an explicit `id` and `route` (`true`, `{}`, or `{ guard, context, input, reenter, description }`) is routable with `xstate.route` and `to: "#id"`.
- `on`: event name or wildcard (`*`, `pointer.*`) to transition config or list of configs. `null`/`false` forbids the event on that branch.
- Transition config: `target` (string, list, or `#id`), `guard`, `actions`, `context`, `reenter`, `forbidden`, `matches`, `description`, `reject` (a non-empty array of rejection reason objects; a rejecting branch cannot also declare `target`, `context`, `actions`, or `reenter`)
- Guards: string named guard, `{ "type": "name", "params": ... }` (params are available to the named guard as `params`), `{ "in": "path" }`, `{ "expr": ... }`, `{ "type": "@xstate.not", "params": { "guard": ... } }`, `{ "type": "@xstate.stateIn", "params": { "stateId": ... } }`, `{ "type": "and" | "or", "guards": [...] }`, or a JSON expression object
- Actions: `{ "type": "exec", "name": ..., "args": ... }`, `{ "type": "assign", "path": ..., "value": ... }`, `{ "type": "assignMerge", "value": ... }`, `{ "type": "raise", ... }`, `{ "type": "sendTo", ... }`, `{ "type": "emit", ... }`, `{ "type": "spawn", ... }`, `{ "type": "stop", ... }`, `{ "type": "cancel", ... }`, `{ "type": "timerStart", ... }`, `{ "type": "log", ... }`
- XState serialized actions: `@xstate.assign` (`context`), `@xstate.raise` (`event`, optional `delay`/`id`), `@xstate.cancel` (`id`), `@xstate.log` (`args`), `@xstate.emit` (`event`), `@xstate.sendTo` (`target`, `event`), `@xstate.spawn`, `@xstate.stop`. Custom `{ "type": "name", "params": ... }` actions become `Exec` effects with `params` as args.
- `after`: delay key (`500`, `"500"`, `"1s"`, `"2m"`, `"1h"`, `"1d"`, shorthand such as `"1h10m10s"`, uppercase `"500MS"`/`"2S"`, ISO 8601 such as `"PT1M30S"`/`"P1W"`, or a named delay) to transition config or list of configs
- `timeout`: number, duration string, named delay, `{ "duration": ... }`, or a JSON expression evaluated at entry against context after entry actions; `onTimeout` is a transition config or list of configs
- `invoke`: `{ "id", "src", "input", "onDone", "onError", "timeout", "onTimeout" }`; `timeout` accepts a number, duration string, `{ "duration": ... }`, or a JSON expression (named delays are not resolved for invoke timeouts) and `onTimeout` is a transition config or list of configs. State-level `onError` handles unhandled child errors and execution errors (`xstate.error.*`).
- `choice`: ordered `{ "when" | "guard", "target", "context", "reenter" }` branches (branch `actions` are ignored, matching XState)
- `delays`: named delay map (number, duration string, `{ "duration": ... }`, or a JSON expression evaluated on each entry against context after entry actions)
- `guards`: named guard definitions, either `{ "when": <guard> }` or a direct guard; named guard `params` are exposed as `params`

Expressions are JSON AST values: literals, `{ "path": "context.x" }`, `{ "path": "event.y" }`, `{ "path": "event" }` (includes `type`), `{ "path": "output" }`, `{ "path": "params" }` (inside named guards), `{ "op": "eq" | "ne" | "lt" | "le" | "gt" | "ge" | "and" | "or" | "not" | "neg" | "add" | "sub" | "mul" | "div" | "mod" | "concat" | "len" | "coalesce", "args": [...] }`, `{ "literal": ... }`, `{ "object": { ... } }`, and `{ "list": [...] }`. `and`, `or`, `add`, and `concat` accept any number of arguments.

## Tests

```sh
export PATH="$HOME/.blood/bin:$PATH"
blood check
blood test
blood lint
```

The suite includes unit tests for the engine, JSON round-tripping, actor behavior, property tests over a reference breaker model, and test-only `verify` integration, plus `conformance_tests.blood`: 176 differential cases whose expected values, context, status, output, and execution traces were captured from `xstate@6.0.0-beta.15` running under a simulated clock. The live differential harness is [`verification/xstate_live_diff.mjs`](../verification/xstate_live_diff.mjs); a live run on 2026-12-28 passed 176/176 cases against `xstate@6.0.0-beta.15`. The full suite currently has 290 tests.

## Benchmarks

`blood bench -k bench_` from the repository root (benchmarks live in the
[`benchmarks`](../benchmarks) package; Blood 0.0.21, `-O3`, Apple arm64; median
ns/iter):

| Benchmark | ns/iter | p95 ns/iter | Peak RSS |
| --- | ---: | ---: | ---: |
| `bench_xstate_mermaid` | 1306.93 | 1341.99 | 2.4 MiB |
| `bench_xstate_actor_run` | 3175.11 | 3277.65 | 2.6 MiB |
| `bench_xstate_initial_step` | 5174.52 | 5399.17 | 2.5 MiB |
| `bench_xstate_json_compile` | 6006.27 | 6235.47 | 2.5 MiB |

## Known differences and limitations

- Root-level named `actions` definitions expand at call sites with a cycle guard; custom action references with no definition become `Exec` effects.
- State `input` is not implemented. Rejecting transitions (`reject`), `Machine.check` (`accepted`/`rejected`/`partial`/`unhandled`), `Machine.can` for accepted/partial events, and the emitted `xstate.rejection` event are implemented; `onRejection` callbacks, invoke `onRejection`, `xstate.rejection.actor`, rejection schemas, and expression-valued rejection payloads are not.
- Rejections on immediately raised internal events are not reported, matching XState; rejections on external, delayed, and lifecycle events are reported.
- `@expr`/`@code` evaluators, `@exprLang`, `schemas`, `meta`/`tags`, `internalEvents`, `enq.listen`/`enq.subscribeTo`, `syncSnapshot`, and `xstate.snapshot.actor` are not implemented.
- `sendTo` to a missing or stopped target leaves the sender active and records the miss in `ActorSystem.errors`; there is no `@xstate.deadLetter` effect or `onRejectedEvent` hook.
- Root-level `timeout`, `invoke`, and `choice` are represented in `MachineConfig`; root-level `onDone` is not. Root transitions must target a child with a leading dot (`.child`) or by id (`#id`), matching XState.
- Invoke timeouts accept numbers, duration strings, `{ "duration": ... }`, or JSON expressions; named delays are not resolved for invoke timeouts. State-level timeouts require an explicit `onTimeout` transition.
- Route `input` is parsed but ignored because state `input` is not implemented.
- Expressions are a JSON AST, not JavaScript; there is no JS runtime or arbitrary code evaluation.
- Execution errors are reported as `xstate.error.execution` string events rather than JavaScript `Error` objects; `onError` transitions recover from them only when declared on an active node.
- `ActorSystem` is deterministic and host-driven; it does not provide async actors, observables, or wall-clock scheduling. Zero-delay timers are scheduled on the virtual clock and fire on `advance(0)`, matching XState's `SimulatedClock`, rather than firing during `run()`. Spawned and invoked children start at the end of the current macrostep, matching XState's deferred starts. Simultaneous timers fire in scheduling order.
- Cancellation is by timer id only; there is no cancel-by-event action. Delayed `sendTo` options (`delay`/`id`) are not supported; use `timerStart` or `raise` for self-delivery. Fractional millisecond delays are truncated to whole milliseconds. Context initializers are not supported.
- Duplicate spawn ids and unknown spawn sources are reported asynchronously as `xstate.error.actor` events rather than aborting the transition.
- Escaped dots in state keys/paths (`foo\.bar`) are not supported; use explicit `#id` targets for keys containing dots.
- Lifecycle events do not carry `sessionId`; stale child events are not filtered by session.
- `Machine.initial(input)` uses `input` as the initial context when the machine declares no `context`, and merges it into `context` otherwise. The `xstate.init` event carries `{ input }`.
