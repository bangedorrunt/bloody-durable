# Durable workflows

`durable.workflow` is a multi-step workflow layer over `durable.execution`
and `durable.stream`. Its API shape follows Rivet Workflows. It adds workflow
definitions, a registry with external actions, `WfCtx` handlers with journaled
steps, durable sleeps and signals, persisted state, version/input pinning,
LIFO saga rollback, history, and joins.

Use it when a process has named steps and needs replay, durable waits,
signals, or compensation. For stateful services and agents, start with
`durable.actors` and the
[golden-path example](../../examples/golden_path/README.md). Workflows run on
`durable.execution`; they do not use actor identity, queues, or promises. For
lower-level job control, use `durable.execution` directly.

## Quick start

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

`run_workflow` is a single worker pass: it starts or re-attaches, claims,
replays recorded effects, and returns a `WorkflowResult`. A completed run
returns the recorded result without re-running the handler. A handler that
sleeps or waits returns `status == .Sleeping` with `until_ms`; call
`run_workflow` again at or after that time, or after `signal_workflow`.

## Definitions and registry

`workflow_def(name, initial_state)` creates a definition with defaults:
version `"1"`, 4 attempts, and exponential retry from 100 ms to 30 s.

```blood
let def: durable.workflow.WorkflowDef = durable.workflow.workflow_def("hello".clone(), "".clone())
let versioned: durable.workflow.WorkflowDef = durable.workflow.WorkflowDef.with_version(def, "2".clone())
let bounded: durable.workflow.WorkflowDef = durable.workflow.WorkflowDef.with_max_attempts(versioned, 1u64)
let retrying: durable.workflow.WorkflowDef = durable.workflow.WorkflowDef.with_retry(
    bounded,
    .Fixed { delay_ms: 100u64 },
)
```

A registry holds workflow definitions and external action definitions:

```blood
let defs: Vec<durable.workflow.WorkflowDef> = [
    durable.workflow.workflow_def("hello".clone(), "".clone()),
    durable.workflow.workflow_def("approval".clone(), "".clone()),
]
let actions: Vec<durable.workflow.ActionDef> = [
    durable.workflow.action_def("greet".clone(), "hello".clone(), "say hello".clone()),
]
let reg: durable.workflow.Registry = durable.workflow.setup(defs, actions)
```

Registry methods: `register`, `register_action`, `get`, `has`, `names`,
`actions_for`, and `find_action`. `run_registered` dispatches by workflow
name and applies the registered definition's version, attempts, and retry
policy.

## WfCtx

Handlers are plain Blood functions `fn(mut WfCtx) -> Result<str, str>`.
There are no closures or dynamic dispatch in the workflow context.

| Method | Behavior |
| --- | --- |
| `ctx.step(name, input, f)` | Journaled effect keyed by `(run_key, name)`. Replays recorded output without calling `f`; fails on input divergence. |
| `ctx.try_step(name, input, f)` | Like `step`, but returns a `TryResult` so a failure can be handled as data. |
| `ctx.step_retry(name, input, max_attempts, f)` | Retry a step within one attempt, then record the final outcome. |
| `ctx.action(name, input, f)` | Run a journaled action step. |
| `ctx.sleep(until_ms)` | Park until `until_ms`; returns `true` when parked. |
| `ctx.wait_for(name, until_ms)` | Park until a named signal arrives or the deadline; returns the payload or `.None`. |
| `ctx.signal(name)` | Read a latched signal payload if present. |
| `ctx.state()` / `ctx.set_state(state)` | Read or persist workflow state across retries. |
| `ctx.rollback_checkpoint(name, input)` | Record a checkpoint for LIFO compensation. |
| `ctx.compensate(name, input, f)` | Run a journaled compensation step. |
| `ctx.attempt()`, `ctx.run_key()`, `ctx.steps()` | Inspect the current attempt, key, and step log. |

## Replay and pinning

Every step is a journaled effect keyed by `(run_key, step)`. On a retry or
recovery pass:

- Recorded outputs are replayed without calling the effect again.
- Recorded failures replay as failures.
- A changed input for the same step fails the run with input divergence.
- The first attempt records `__version` and `__input`; a later pass with a
  different definition version or input fails with `version_mismatch` or
  `input_divergence`.

Reserved effect names (`__state`, `__input`, `__version`, `__output`,
`__error`, `__rollback`) are hidden from `WorkflowHistory.steps`.

## Sleeps and signals

```blood
fn approval(mut ctx: durable.workflow.WfCtx) -> Result<str, str> {
    let a: str = ctx.step("prep", "order", step_ok)?
    match ctx.wait_for("approve", 5000u64) {
        .Some(v) => .Ok("${a}:${v}"),
        .None => .Ok("waiting"),
    }
}
```

Drive the workflow in two passes:

```blood
let parked: durable.workflow.WorkflowResult = durable.workflow.run_registered(
    mut e, reg.clone(), "approval".clone(), "wf-2".clone(), "in".clone(), 1000u64, approval)?

let _ = durable.workflow.signal_workflow(
    mut e, "wf-2".clone(), "approve".clone(), "yes".clone(), 1100u64)?

let resumed: durable.workflow.WorkflowResult = durable.workflow.run_registered(
    mut e, reg.clone(), "approval".clone(), "wf-2".clone(), "in".clone(), 1100u64, approval)?
```

`WorkflowStatus` values are `Pending`, `Running`, `Sleeping`, `Completed`,
`Failed`, `Cancelled`, `RollingBack`, and `Unknown`. Use
`WorkflowStatus.as_str` and `WorkflowStatus.is_terminal`.

## Saga rollback

Record checkpoints as work succeeds. If the handler fails terminally,
`run_workflow_saga` compensates checkpoints in LIFO order through the
compensator function, journaling each compensation so a resumed rollback does
not repeat one.

```blood
fn reserve(mut ctx: durable.workflow.WfCtx) -> Result<str, str> {
    let _ = ctx.rollback_checkpoint("reserve", "seat-1")?
    let _ = ctx.rollback_checkpoint("charge", "42")?
    .Err("payment declined".clone())
}

fn compensator(name: str, input: str) -> Result<str, str> {
    .Ok("undo:${name}:${input}")
}

let saga_def: durable.workflow.WorkflowDef = durable.workflow.WorkflowDef.with_max_attempts(
    durable.workflow.workflow_def("saga".clone(), "".clone()),
    1u64,
)
let saga: durable.workflow.WorkflowResult = durable.workflow.run_workflow_saga(
    mut e, saga_def, "wf-3".clone(), "in".clone(), 1000u64, reserve, compensator)?
```

Rollback checkpoints are recorded as `rollback:<name>` steps and
compensations as `compensate:<name>` steps. A compensation failure reports
`rollback_failed`.

## Actions, history, and joins

- `ctx.action(name, input, f)` runs a journaled action step inside a
  workflow.
- `invoke_action(e, reg, workflow, action, key, input, now_ms, handler)` runs
  a registered action as a standalone journaled effect using the run key
  `action:<workflow>:<key>`.
- `query_workflow(e, key)` returns the current `WorkflowStatus`.
- `workflow_history(e, key)` returns status, state, input, version, and
  non-reserved steps.
- `cancel_workflow(e, key, now_ms)` cancels a sleeping/running workflow.
- `signal_workflow(e, key, signal_id, payload, now_ms)` latches a signal.
- `join_workflows(e, keys)` evaluates child workflow statuses with fail-fast
  join semantics.

```blood
let hist: durable.workflow.WorkflowHistory = durable.workflow.workflow_history(e, "wf-1".clone())?
```

## Limits and notes

- Handlers are plain Blood functions; there are no closures or dynamic
  dispatch in the workflow context.
- `run_workflow` is a single worker pass. A scheduler drives due runs with
  `durable.execution.tick` or by calling `run_workflow` again.
- `run_workflow` is idempotent for a completed run.
- Reserved effect names are hidden from history.
- `invoke_action` uses a separate run key so action effects do not collide
  with workflow steps.
- The engine is deterministic: pass `now_ms` explicitly.

## Testing

```sh
blood test durable.workflow
```

The suite covers workflow run/replay, sleep and signal wakeups, state
persistence, `try_step`, version/input pinning, LIFO saga compensation,
rollback failure, journaled actions, registry dispatch, cancellation, joins,
and the `WfSpec` `pkg/verify` model with mutation gates and property tests.
See [`durable/workflow/README.md`](../../durable/workflow/README.md).
