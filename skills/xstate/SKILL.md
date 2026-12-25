---
name: xstate
description: Models and implements Blood-native XState v6 statecharts and deterministic actors with the bloody-durable xstate package. Use when a task involves JSON machines, guards, actions, parallel/history/choice states, timers, invoke, routes, rejections, ActorSystem, or Mermaid export.
---

# xstate (Blood)

## Overview

The `xstate` package is a Blood-native port of the core XState v6 statechart
semantics: a pure statechart engine, JSON machine definitions, a deterministic
host-driven actor system, Mermaid export, and a test-only `pkg/verify` model.

It is not a JavaScript runtime. Expressions and guards are JSON AST values
evaluated by the Blood engine; there are no JS functions, observables,
framework adapters, inspector, SCXML, or `xstate/store`.

Read the full guide at [`docs/guides/xstate.md`](../../docs/guides/xstate.md)
and the package reference at [`xstate/README.md`](../../xstate/README.md).

## When to use

- Finite modes, guarded transitions, parallel/history/choice states.
- JSON machine definitions with `after`, `timeout`, `invoke`, or `route`.
- Deterministic actors with mailboxes, spawn/invoke, virtual timers, and
  recorded effects.
- Rejecting transitions and `Machine.check` / `Machine.can`.
- Mermaid state diagrams.

**Do NOT use when:**

- You need crash recovery, retries, or durable side effects; use
  `durable.execution` or `durable.workflow`.
- The task is TypeScript/JavaScript XState v5; this is the Blood package.

## Workflow

### 1. Define a JSON machine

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
```

`machineFromJSON` fails with `xstate.MachineError` on invalid definitions.
`machineToJSON(m)` serializes a compiled machine.

### 2. Step the pure engine

```blood
let out = m.initial(.Null)
let next = m.step(move out.state, xstate.Event.new("play"))
assert next.state.matches(m, "playing")
```

- `Machine.initial(input)` builds the initial state; `input` seeds context
  when no `context` is declared, or merges into it.
- `Machine.step(state, event)` returns a `StepOutcome` with next state,
  effects, and taken transitions.
- `Machine.check(state, event)` classifies `accepted`, `rejected`, `partial`,
  or `unhandled`.
- `Machine.can(state, event)` is true for accepted/partial events.
- `Machine.matches(state, path)` tests state membership.
- `Machine.to_mermaid(m)` renders a Mermaid state diagram.

### 3. Use the actor system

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

`ActorSystem` is deterministic and host-driven:

- `run()` drains mailboxes until idle.
- `advance(ms)` moves the virtual clock and fires due timers in order,
  including timers scheduled by earlier timers.
- `send`, `send_to`, `find`, `actor`, `matches`, `state`, `status`, `value`,
  `output`, `context_get`, `executed_names`, and `stop` inspect or drive
  actors.
- Effects are recorded (`executed`, `emitted`, `logs`, timers), not dispatched
  to external runtimes.

### 4. Model guards, actions, and timing

- Guards: named guard, `{ "type": "name", "params": ... }`, `{ "in": "path" }`,
  `{ "expr": ... }`, `@xstate.not`, `@xstate.stateIn`, `and`/`or`, or a JSON
  expression.
- Actions: `exec`, `assign`, `assignMerge`, `raise`, `sendTo`, `emit`,
  `spawn`, `stop`, `cancel`, `timerStart`, `log`, and serialized
  `@xstate.*` forms. Custom actions become `Exec` effects with `params`.
- Expressions are JSON AST values: literals, `path`, `op` (`eq`, `ne`, `lt`,
  `le`, `gt`, `ge`, `and`, `or`, `not`, `neg`, `add`, `sub`, `mul`, `div`,
  `mod`, `concat`, `len`, `coalesce`), `object`, and `list`.
- `after` accepts numbers, duration strings, shorthand, uppercase units, ISO
  8601, or named delays. `timeout` accepts a number, duration string, named
  delay, `{ "duration": ... }`, or JSON expression.
- `invoke` supports `onDone`, `onError`, `timeout`, and `onTimeout`.
- `choice` branches are ordered; branch `actions` are ignored, matching
  XState.
- `route` marks a state with an explicit `id` as routable with
  `xstate.route` / `to: "#id"`.

### 5. Handle rejections

Rejecting transitions (`reject`) produce `Machine.check` results and an
emitted `xstate.rejection` event. A rejecting branch cannot also declare
`target`, `context`, `actions`, or `reenter`. Rejections on immediately raised
internal events are not reported, matching XState; external, delayed, and
lifecycle rejections are reported.

### 6. Test

Run `blood test xstate`. The suite includes 176 differential conformance
cases captured from `xstate@6.0.0-beta.15` under a simulated clock, plus
engine, JSON, actor, and test-only `verify` tests.

## Checklist

- [ ] The machine is JSON, not JavaScript; expressions use the Blood AST.
- [ ] `Machine.initial` input semantics match the machine's `context`.
- [ ] Timers are driven with `sys.advance(ms)`; zero-delay timers fire on
  `advance(0)`.
- [ ] Spawned/invoked children start at the end of the macrostep.
- [ ] Known differences are respected (no state `input`, no `@expr`/`@code`,
  no observables, no async actors).
- [ ] `blood test xstate` passes.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Expecting JavaScript functions in guards/actions | Use JSON AST expressions and built-in action types |
| Expecting `run()` to fire zero-delay timers | Call `advance(0)` after `run()` |
| Using root `onDone` | Root `onDone` is not implemented; use child/state handlers |
| Using named delays for invoke timeouts | Use a number, duration string, `{ "duration": ... }`, or JSON expression |
| Using escaped dots in state keys | Use explicit `#id` targets for keys containing dots |
| Expecting async actors or observables | `ActorSystem` is deterministic and host-driven |
