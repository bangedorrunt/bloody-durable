# XState statecharts in Blood

The `xstate` package is a Blood-native port of the core XState v6 statechart
semantics: a pure statechart engine, JSON machine definitions, a deterministic
host-driven actor system, Mermaid export, and a test-only `pkg/verify` model.

It is deliberately scoped to the pure core. It does not embed a JavaScript
runtime, observables, framework adapters, the inspector, the codemod, SCXML,
or `xstate/store`. Expressions and guards are JSON AST values evaluated by the
Blood engine rather than JavaScript functions.

Use it for finite modes, guarded transitions, parallel/history/choice states,
timers, and deterministic actor flows. Use `durable.workflow` or
`durable.execution` when the main requirement is crash recovery, retries, or
durable side effects.

## Upstream XState docs map

The contract pins `xstate@6.0.0-beta.15` and marks `xstate.core` and
`xstate.actors` as `adapted`. This table maps the upstream docs topics to the
local core. See [Upstream docs parity](upstream-parity.md) for the full
surface list.

| XState docs topic | Local equivalent | Notes |
| --- | --- | --- |
| State machines, states, transitions, events | JSON `states`, `initial`, and `on`; `Machine.initial`, `Machine.step` | Same statechart shape; transitions are deterministic steps of a pure engine. |
| Statecharts: parent, parallel, final, history, choice | Nested `states`, `type: "parallel"`, `type: "final"`, history states, `choice` branches | Included, including history targets and ordered choice branches. |
| Context, `assign`, guards, actions | `context`, `assign`, `assignMerge`, JSON AST guards, `exec` and named actions | Expressions and guards are JSON AST values. There are no JavaScript callbacks. |
| Actor model, `createActor`, `invoke`, mailboxes | `ActorSystem.spawn`, `send`, `send_to`, `run`, `advance`, `invoke`, `stop` | Deterministic, host-driven actors with recorded effects and a virtual clock. No async actors or observables. |
| Timers, `after`, delays, timeouts | `after`, `timeout`, named `delays`, `timerStart`, `cancel`; `ActorSystem.advance(ms)` | Zero-delay timers fire on `advance(0)`. Simultaneous timers fire in scheduling order. |
| Rejections and `Machine.check` | `reject`, `Machine.check`, `Machine.can`, `xstate.rejection` event | Callbacks, actor rejection events, schemas, and expression-valued payloads are not implemented. |
| Testing and model-based tools | `pkg/verify` `MachineModel`, 176 differential cases, property tests, Stately model and trace conform | Blood tests and external Stately checks replace the JavaScript `@xstate/test` integration. |
| Stately Studio, inspector, visualization | `Machine.to_mermaid` | Mermaid export only; no Stately Studio, inspector, editor, or VS Code integration. |
| Framework adapters and `xstate/store` | None | No React, Vue, Svelte, Solid, or store package. |

Translation quick map:

| XState TypeScript | Blood |
| --- | --- |
| `createMachine({...})` | `xstate.machineFromJSON(...)` or `xstate.compile(...)` |
| `assign({ count: ({context}) => context.count + 1 })` | `assign` action with a JSON AST value, or `assignMerge` |
| Guard or action function | Named guard or action in JSON, or an `exec` action with `params` |
| `createActor(machine).start()` | `ActorSystem.new()`, `register`, `spawn`, `run` |
| `actor.send({ type: "PLAY" })` | `sys.send(id, xstate.Event.new("play"))` or `with_data` |
| Delayed events and `after` | `after`, `timeout`, or `timerStart`; drive time with `sys.advance(ms)` |
| Model-based tests | Test `Machine.step` directly or use `pkg/verify` |

## Pure machine quick start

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

`machineFromJSON` fails with `xstate.MachineError` on invalid definitions.
`machineToJSON(m)` serializes a compiled machine back to JSON.

Core machine methods:

| Method | Purpose |
| --- | --- |
| `Machine.initial(input)` | Build the initial `MachineState`; `input` seeds context when no `context` is declared, or merges into it |
| `Machine.step(state, event)` | Run a macrostep and return a `StepOutcome` with the next state, effects, and taken transitions |
| `Machine.check(state, event)` | Classify the event as `accepted`, `rejected`, `partial`, or `unhandled` |
| `Machine.can(state, event)` | True when the event is accepted or partially accepted |
| `Machine.matches(state, path)` | Test whether the state matches a path |
| `Machine.to_mermaid(m)` | Render the machine as a Mermaid state diagram |

`MachineState` also exposes `value(m)` and `context_get(path)`.

## JSON machine format

The JSON format follows XState v6 machine configuration closely:

- `id`, `initial`, `context`, `output`, `version`, `options.maxIterations`.
- `states`: nested compound, parallel, final, history, and choice states.
  History states require a non-empty `target`; `history: true | "shallow" |
  "deep"` is accepted.
- A state with an explicit `id` and `route` (`true`, `{}`, or
  `{ guard, context, input, reenter, description }`) is routable with
  `xstate.route` and `to: "#id"`.
- `on`: event name or wildcard (`*`, `pointer.*`) to a transition config or
  list of configs. `null`/`false` forbids the event on that branch.
- Transition config: `target` (string, list, or `#id`), `guard`, `actions`,
  `context`, `reenter`, `forbidden`, `matches`, `description`, and `reject`
  (a non-empty array of rejection reason objects; a rejecting branch cannot
  also declare `target`, `context`, `actions`, or `reenter`).
- `guards`: named guard definitions, either `{ "when": <guard> }` or a direct
  guard; named guard `params` are exposed as `params`.
- `actions`: `exec`, `assign`, `assignMerge`, `raise`, `sendTo`, `emit`,
  `spawn`, `stop`, `cancel`, `timerStart`, and `log`.
- XState serialized actions: `@xstate.assign`, `@xstate.raise`, `@xstate.cancel`,
  `@xstate.log`, `@xstate.emit`, `@xstate.sendTo`, `@xstate.spawn`, and
  `@xstate.stop`. Custom `{ "type": "name", "params": ... }` actions become
  `Exec` effects with `params` as args.
- `after`: delay key (`500`, `"500"`, `"1s"`, `"2m"`, `"1h"`, `"1d"`,
  shorthand such as `"1h10m10s"`, uppercase `"500MS"`/`"2S"`, ISO 8601 such as
  `"PT1M30S"`/`"P1W"`, or a named delay) to a transition config or list.
- `timeout`: number, duration string, named delay, `{ "duration": ... }`, or a
  JSON expression evaluated at entry against context after entry actions;
  `onTimeout` is a transition config or list.
- `invoke`: `{ "id", "src", "input", "onDone", "onError", "timeout",
  "onTimeout" }`. `timeout` accepts a number, duration string,
  `{ "duration": ... }`, or a JSON expression; named delays are not resolved
  for invoke timeouts. State-level `onError` handles unhandled child errors
  and execution errors (`xstate.error.*`).
- `choice`: ordered `{ "when" | "guard", "target", "context", "reenter" }`
  branches (branch `actions` are ignored, matching XState).
- `delays`: named delay map (number, duration string, `{ "duration": ... }`,
  or a JSON expression evaluated on each entry against context after entry
  actions).

### Guards and expressions

Guards can be a string named guard, `{ "type": "name", "params": ... }`,
`{ "in": "path" }`, `{ "expr": ... }`, `{ "type": "@xstate.not", "params":
{ "guard": ... } }`, `{ "type": "@xstate.stateIn", "params": { "stateId":
... } }`, `{ "type": "and" | "or", "guards": [...] }`, or a JSON expression
object.

Expressions are JSON AST values:

- Literals and `{ "literal": ... }`.
- Paths: `{ "path": "context.x" }`, `{ "path": "event.y" }`,
  `{ "path": "event" }` (includes `type`), `{ "path": "output" }`, and
  `{ "path": "params" }` inside named guards.
- Operators: `eq`, `ne`, `lt`, `le`, `gt`, `ge`, `and`, `or`, `not`, `neg`,
  `add`, `sub`, `mul`, `div`, `mod`, `concat`, `len`, and `coalesce`.
- `{ "object": { ... } }` and `{ "list": [...] }`.

`and`, `or`, `add`, and `concat` accept any number of arguments.

## Actor system

`ActorSystem` is deterministic and host-driven. `run()` drains mailboxes until
idle; `advance(ms)` moves the virtual clock and fires due timers in order,
including timers scheduled by earlier timers. Effects are recorded (`executed`,
`emitted`, `logs`, timers) rather than dispatched to external runtimes.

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

Actor system methods:

| Method | Purpose |
| --- | --- |
| `register(name, machine)` | Register a machine by source name |
| `spawn(name, input)` | Spawn a root actor and return its numeric id |
| `send(actor, event)` / `send_to(actor, target, event)` | Enqueue an event for an actor or named target |
| `run()` | Drain mailboxes until idle; returns whether work ran |
| `advance(delta_ms)` | Advance the virtual clock and fire due timers |
| `find(id)` / `actor(idx)` | Look up an actor by spawn id or index |
| `matches(idx, path)` / `state(idx)` / `status(idx)` | Inspect actor state |
| `value(idx)` / `output(idx)` / `context_get(idx, path)` | Inspect actor value, output, or context |
| `executed_names()` | Recorded executed action names |
| `stop(idx)` | Stop an actor |

Zero-delay timers are scheduled on the virtual clock and fire on
`advance(0)`, matching XState's `SimulatedClock`, rather than firing during
`run()`. Spawned and invoked children start at the end of the current
macrostep, matching XState's deferred starts. Simultaneous timers fire in
scheduling order.

## Timers, invoke, routes, and rejections

- `after` and `timeout` transitions use the machine's virtual timers in the
  actor system; the pure engine emits the corresponding timer effects.
- `invoke` starts child actors at the end of the macrostep and routes
  `onDone`/`onError`/`onTimeout` back to the parent.
- `route` marks a state as routable by explicit `id`; `to: "#id"` targets it.
- Rejecting transitions (`reject`) produce `Machine.check` results and an
  emitted `xstate.rejection` event. `Machine.can` is true for accepted and
  partial events.

## Mermaid export

```blood
let diagram: str = xstate.Machine.to_mermaid(m)
```

The output is a Mermaid `stateDiagram-v2` representation of the compiled
machine, suitable for docs and review.

## Verify integration

`xstate/verify_tests.blood` defines a test-only `MachineModel` in
`xstate.tests` implementing `verify.Model<ModelState, Event>` and
`verify.Named<Event>`. The package declares `verify` as a test dependency, so
consumers do not need it at runtime. The tests explore a breaker machine,
check input-driven initial snapshots, and render Mermaid.

The suite also includes `conformance_tests.blood`: 176 differential cases
whose expected values, context, status, output, and execution traces were
captured from `xstate@6.0.0-beta.15` running under a simulated clock. A live
differential run on 2026-12-28 using
[`verification/xstate_live_diff.mjs`](../../verification/xstate_live_diff.mjs)
passed all 176 cases against `xstate@6.0.0-beta.15`.

## Known differences and limitations

- Root-level `actions` definitions are parsed, serialized and expanded at
  execution time (cycles stop after 32 steps); custom action references with no
  definition become `Exec` effects.
- State `input` is not implemented. Rejecting transitions, `Machine.check`,
  `Machine.can` for accepted/partial events, and the emitted
  `xstate.rejection` event are implemented; `onRejection` callbacks, invoke
  `onRejection`, `xstate.rejection.actor`, rejection schemas, and
  expression-valued rejection payloads are not.
- Rejections on immediately raised internal events are not reported, matching
  XState; rejections on external, delayed, and lifecycle events are reported.
- `@expr`/`@code` evaluators, `@exprLang`, `schemas`, `meta`/`tags`,
  `internalEvents`, `enq.listen`/`enq.subscribeTo`, `syncSnapshot`, and
  `xstate.snapshot.actor` are not implemented.
- `sendTo` to a missing or stopped target leaves the sender active and records
  the miss in `ActorSystem.errors`; there is no `@xstate.deadLetter` effect or
  `onRejectedEvent` hook.
- Root-level `timeout`, `invoke`, and `choice` are represented in
  `MachineConfig`; root-level `onDone` is not. Root transitions must target a
  child with a leading dot (`.child`) or by id (`#id`), matching XState.
- Invoke timeouts accept numbers, duration strings, `{ "duration": ... }`, or
  JSON expressions; named delays are not resolved for invoke timeouts.
  State-level timeouts require an explicit `onTimeout` transition.
- Route `input` is parsed but ignored because state `input` is not implemented.
- Expressions are a JSON AST, not JavaScript; there is no JS runtime or
  arbitrary code evaluation.
- Execution errors are reported as `xstate.error.execution` string events
  rather than JavaScript `Error` objects; `onError` transitions recover from
  them only when declared on an active node.
- `ActorSystem` is deterministic and host-driven; it does not provide async
  actors, observables, or wall-clock scheduling.
- Cancellation is by timer id only; there is no cancel-by-event action.
  Delayed `sendTo` options (`delay`/`id`) are not supported; use `timerStart`
  or `raise` for self-delivery. Fractional millisecond delays are truncated to
  whole milliseconds. Context initializers are not supported.
- Duplicate spawn ids and unknown spawn sources are reported asynchronously as
  `xstate.error.actor` events rather than aborting the transition.
- Escaped dots in state keys/paths (`foo\.bar`) are not supported; use
  explicit `#id` targets for keys containing dots.
- Lifecycle events do not carry `sessionId`; stale child events are not
  filtered by session.
- `Machine.initial(input)` uses `input` as the initial context when the machine
  declares no `context`, and merges it into `context` otherwise. The
  `xstate.init` event carries `{ input }`.

## Testing

```sh
blood test xstate
```

The suite covers the engine, JSON round-tripping, actor behavior, test-only
`verify` integration, and 176 differential conformance cases. See
[`xstate/README.md`](../../xstate/README.md).
