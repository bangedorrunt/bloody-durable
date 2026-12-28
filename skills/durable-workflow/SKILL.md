---
name: durable-workflow
description: Builds and reviews durable multi-step workflows with the bloody-durable durable.workflow package. Use when a task involves WorkflowDef, Registry, WfCtx, journaled steps, replay, sleeps, signals, saga rollback, workflow history, or joins.
---

# durable.workflow

## Overview

`durable.workflow` is a multi-step workflow layer over `durable.execution`
and `durable.stream`, with an API shape that follows Rivet Workflows:
definitions, a registry with actions, `WfCtx` handlers, journaled steps,
replay, durable sleeps and signals, persisted state, version/input pinning,
LIFO saga rollback, history, and joins. Workflows do not inherit actor
identity, queues, or promises; use `durable.actors` for stateful services.

Read the full guide at
[`docs/guides/durable-workflows.md`](../../docs/guides/durable-workflows.md)
and the package reference at
[`durable/workflow/README.md`](../../durable/workflow/README.md).

## When to use

- A multi-step business process with named steps and replay.
- Durable sleeps or human-in-the-loop signal waits.
- Saga compensation on terminal failure.
- Workflow definitions with version/attempt/retry policy and registry
  dispatch.
- Workflow history, cancellation, signals, or joins.

**Do NOT use when:**

- You need low-level lease/fence control; use `durable.execution`.
- You only need an event log or SSE; use `durable.stream`.

## Workflow

### 1. Define a workflow and handler

```blood
fn step_ok(input: str) -> Result<str, str> {
    .Ok("out:${input}")
}

fn hello(mut ctx: durable.workflow.WfCtx) -> Result<str, str> {
    let a: str = ctx.step("greet", "world", step_ok)?
    let b: str = ctx.step("shout", a.clone(), step_ok)?
    .Ok("${a}|${b}")
}
```

`workflow_def(name, initial_state)` defaults to version `"1"`, 4 attempts,
and exponential retry from 100 ms to 30 s. Override with
`WorkflowDef.with_version`, `with_max_attempts`, and `with_retry`.

### 2. Run it

```blood
let e: durable.execution.Engine = durable.execution.Engine.new_memory()
let def: durable.workflow.WorkflowDef = durable.workflow.workflow_def("hello".clone(), "".clone())
let res: durable.workflow.WorkflowResult = durable.workflow.run_workflow(
    mut e, def, "wf-1".clone(), "in".clone(), 1000u64, hello)?
```

`run_workflow` is a single worker pass: start/re-attach, claim, replay, and
return. A completed run returns its recorded result without re-running the
handler. A sleeping/waiting handler returns `status == .Sleeping` with
`until_ms`; call `run_workflow` again at/after that time or after a signal.

### 3. Use WfCtx

| Method | Behavior |
| --- | --- |
| `ctx.step(name, input, f)` | Journaled effect; replays recorded output, rejects input divergence |
| `ctx.try_step(name, input, f)` | Like `step`, but returns `TryResult` for failure-as-data |
| `ctx.step_retry(name, input, max_attempts, f)` | Retry within one attempt, record final outcome |
| `ctx.action(name, input, f)` | Journaled action step |
| `ctx.sleep(until_ms)` | Park until the deadline |
| `ctx.wait_for(name, until_ms)` | Park until a signal or deadline; returns payload or `.None` |
| `ctx.signal(name)` | Read a latched signal payload |
| `ctx.state()` / `ctx.set_state(state)` | Persisted workflow state |
| `ctx.rollback_checkpoint(name, input)` | Record a saga checkpoint |
| `ctx.compensate(name, input, f)` | Journaled compensation step |
| `ctx.attempt()`, `ctx.run_key()`, `ctx.steps()` | Inspect the current pass |

### 4. Handle signals and sleeps

```blood
fn approval(mut ctx: durable.workflow.WfCtx) -> Result<str, str> {
    let a: str = ctx.step("prep", "order", step_ok)?
    match ctx.wait_for("approve", 5000u64) {
        .Some(v) => .Ok("${a}:${v}"),
        .None => .Ok("waiting"),
    }
}
```

Signal with `signal_workflow(e, key, signal_id, payload, now_ms)`, then call
`run_workflow` again. `WorkflowStatus` values: `Pending`, `Running`,
`Sleeping`, `Completed`, `Failed`, `Cancelled`, `RollingBack`, `Unknown`.

### 5. Use the registry and actions

```blood
let defs: Vec<durable.workflow.WorkflowDef> = [
    durable.workflow.workflow_def("hello".clone(), "".clone()),
]
let actions: Vec<durable.workflow.ActionDef> = [
    durable.workflow.action_def("greet".clone(), "hello".clone(), "say hello".clone()),
]
let reg: durable.workflow.Registry = durable.workflow.setup(defs, actions)
let res: durable.workflow.WorkflowResult = durable.workflow.run_registered(
    mut e, reg.clone(), "hello".clone(), "wf-1".clone(), "in".clone(), 1000u64, hello)?
```

`invoke_action` runs a registered action as a standalone journaled effect
under `action:<workflow>:<key>`. `query_workflow`, `workflow_history`,
`cancel_workflow`, `signal_workflow`, and `join_workflows` cover inspection
and coordination.

### 6. Use saga rollback

```blood
fn reserve(mut ctx: durable.workflow.WfCtx) -> Result<str, str> {
    let _ = ctx.rollback_checkpoint("reserve", "seat-1")?
    let _ = ctx.rollback_checkpoint("charge", "42")?
    .Err("payment declined".clone())
}

fn compensator(name: str, input: str) -> Result<str, str> {
    .Ok("undo:${name}:${input}")
}

let saga: durable.workflow.WorkflowResult = durable.workflow.run_workflow_saga(
    mut e, saga_def, "wf-3".clone(), "in".clone(), 1000u64, reserve, compensator)?
```

Compensations run in LIFO order and are journaled so a resumed rollback does
not repeat one. A compensation failure reports `rollback_failed`.

### 7. Test

Run `blood test durable.workflow`. Cover replay (step not re-called), sleep
and signal wakeups, state persistence, version/input pinning, LIFO saga
order, rollback failure, actions, registry dispatch, cancellation, and joins.

## Checklist

- [ ] Handlers are plain `fn(mut WfCtx) -> Result<str, str>`.
- [ ] Side effects use `ctx.step` / `ctx.action` / `ctx.compensate`.
- [ ] Sleeping runs are driven again at/after `until_ms` or after a signal.
- [ ] Version/input changes are intentional; pinning rejects mismatches.
- [ ] Saga checkpoints are recorded before the work they compensate.
- [ ] `blood test durable.workflow` passes.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Calling a step effect directly on retry | Use `ctx.step`; replay returns the recorded output |
| Expecting `run_workflow` to loop on sleeps | It is one worker pass; call it again or drive a scheduler |
| Changing input or version on a retry | Keep them stable; pinning rejects mismatches |
| Recording checkpoints after the risky work | Record before the work so rollback can compensate |
| Adding closures or dynamic dispatch to handlers | Handlers are plain Blood functions |
| Expecting reserved effects in history | `__state`, `__input`, `__version`, `__output`, `__error`, `__rollback` are hidden |
