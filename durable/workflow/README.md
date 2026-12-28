# durable.workflow

A multi-step workflow layer in pure Blood on top of `durable.execution` and
`durable.stream`, with an API shape that follows Rivet Workflows: workflow
definitions, a registry with external actions, `run(ctx)` handlers with
journaled steps, durable sleeps, signals, persisted state, version/input
pinning, LIFO saga rollback, history and joins.

For stateful services and agents, start with `durable.actors` and the
[golden-path example](../../examples/golden_path/README.md). Workflows run on
`durable.execution` and do not inherit actor identity, queues, or promises.

No Rust, C, or FFI.

Full guide: [`docs/guides/durable-workflows.md`](../../docs/guides/durable-workflows.md).
Upstream guides: [Rivet mapping](../../docs/guides/rivet-mapping.md),
[Golem mapping](../../docs/guides/golem-mapping.md), and
[upstream docs parity](../../docs/guides/upstream-parity.md).
Agent skill: [`skills/durable-workflow/SKILL.md`](../../skills/durable-workflow/SKILL.md).

## What it does

- **Definitions**: `workflow_def(name, initial_state)` with `with_version`,
  `with_max_attempts`, `with_retry` (defaults: version `"1"`, 4 attempts,
  exponential 100 ms..30 s).
- **Registry**: `setup(defs, actions)`, `register`, `register_action`, `get`,
  `has`, `names`, `actions_for`, `find_action`; `run_registered` dispatches by
  name.
- **Context (`WfCtx`)**: `step`, `try_step`, `step_retry`, `action`, `sleep`,
  `wait_for`, `signal`, `state`, `set_state`, `rollback_checkpoint`,
  `compensate`, `attempt`, `run_key`, `steps`.
- **Replay**: every step is a journaled effect keyed by `(run_key, step)`;
  a retry replays recorded outputs without calling the effect again, replays
  recorded failures as failures, and fails the run on input divergence.
- **Pinning**: the first attempt records `__version` and `__input`; a later
  pass with a different definition version or input fails with
  `version_mismatch` / `input_divergence`.
- **Statuses**: `Pending`, `Running`, `Sleeping`, `Completed`, `Failed`,
  `Cancelled`, `RollingBack`, `Unknown` (`WorkflowStatus.as_str`,
  `is_terminal`).
- **Sleep and signals**: `sleep(until_ms)` parks and returns `true`; call the
  runner again at/after the deadline. `wait_for(name, until_ms)` parks until a
  signal arrives (or the deadline), then returns the payload.
- **Saga**: `rollback_checkpoint(name, input)` records a checkpoint;
  `run_workflow_saga` compensates checkpoints in LIFO order on terminal
  failure through `compensator(name, input)`, journaling each compensation so
  a resumed rollback never repeats one. Rollback failure reports
  `rollback_failed`.
- **Actions**: `ctx.action(name, input, f)` runs a journaled action step;
  `invoke_action` runs a registered action as a standalone journaled effect.
- **History and queries**: `query_workflow`, `workflow_history` (status,
  state, input, version, non-reserved steps), `cancel_workflow`,
  `signal_workflow`, `join_workflows`.

## Layout

| File | Role |
| --- | --- |
| `types.blood` | `WorkflowDef`, `ActionDef`, `Registry`, statuses, results, history |
| `ctx.blood` | `WfCtx` wrapping `durable.execution.RunCtx` |
| `engine.blood` | `run_workflow`, `run_workflow_saga`, `run_registered`, `invoke_action`, queries, cancel, signal, history, join |
| `workflow_tests.blood` | Workflow behavior tests (14) |
| `verify_tests.blood` | `pkg/verify` replay model, mutation gate, property tests (5) |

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
    mut e, def, "wf-1".clone(), "in".clone(), 1000u64, hello)?
```

A handler that sleeps or waits returns a `WorkflowResult` with
`status == .Sleeping` and `until_ms`; call `run_workflow` again at/after that
time (or after `signal_workflow`) to resume. `run_workflow` is idempotent for
a completed run: it returns the recorded result without re-running the
handler.

Saga example:

```blood
fn reserve(mut ctx: durable.workflow.WfCtx) -> Result<str, str> {
    let _ = ctx.rollback_checkpoint("reserve", "seat-1")?
    let _ = ctx.rollback_checkpoint("charge", "42")?
    .Err("payment declined".clone())
}

fn compensator(name: str, input: str) -> Result<str, str> {
    .Ok("undo:${name}:${input}")
}

let res: durable.workflow.WorkflowResult = durable.workflow.run_workflow_saga(
    mut e, def, "wf-saga".clone(), "in".clone(), 1000u64, reserve, compensator)?
```

A complete runnable demo is in
[`examples/workflow_demo.blood`](../../examples/workflow_demo.blood).

## Verification

`blood test durable.workflow` runs 20 tests:

- **Workflow tests (14)**: run and complete, retry replay without re-calling
  steps, sleep park/resume, `wait_for` signal wake and payload resume, state
  persistence across retries, `try_step` failure-as-data, version mismatch,
  input divergence, LIFO saga compensation, rollback failure reporting,
  journaled action replay, registry registration/dispatch, cancel of a
  sleeping run, join evaluation.
- **Verify tests (5)**: `WfSpec` replay model with conformance SUT over the
  real `run_workflow` / `run_workflow_saga`:
  - exhaustive safety + conformance over the workflow replay protocol
    (steps, sleep, wake, divergence, version, rollback, failed, signal,
    cancel);
  - 10 planted bugs caught by `verify.breaks` (`replay_calls_step`,
    `sleep_does_not_park`, `wake_does_not_resume`, `divergence_runs_handler`,
    `version_mismatch_runs_handler`, `rollback_wrong_order`, `rollback_skips`,
    `failed_not_terminal`, `signal_not_consumed`, `cancel_not_terminal`);
  - property tests: definition defaults/overrides, registry register/lookup
    round-trip, history steps match recorded non-reserved effects.
- **Regression tests (1)**: workflow consumes only the signals its handler
  actually used, preserving unconsumed signals across park and retry.

## Benchmarks

`blood bench -k bench_` from the repository root (benchmarks live in the
[`benchmarks`](../../benchmarks) package; Blood 0.0.25, `-O3`, Apple arm64; median
ns/iter):

| Benchmark | ns/iter | p95 ns/iter | Peak RSS |
| --- | ---: | ---: | ---: |
| `bench_registry_lookup` | 44.04 | 45.14 | 2.0 MiB |
| `bench_join_workflows` | 338.24 | 347.11 | 2.8 MiB |
| `bench_workflow_history` | 529.16 | 540.20 | 2.6 MiB |
| `bench_workflow_saga_rollback` | 2579.67 | 2978.17 | 29.0 MiB |
| `bench_workflow_run` | 2993.25 | 3348.78 | 8.9 MiB |
| `bench_workflow_replay` | 3894.45 | 3990.07 | 5.7 MiB |

Run/replay/saga benchmarks reset the in-memory engine every 4096 iterations
so peak RSS reflects steady-state work.

## Using it from another package

```blood
Dep {
    name: "durable.workflow"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "durable/workflow" }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
```

It depends on `durable.execution` and `durable.stream` (and through them
`http`); see the root README for the workspace grants those packages need.
From a local checkout use `.Path { path: "../bloody-durable/durable/workflow" }`.

## Limits and notes

- Handlers are plain Blood functions `fn(mut WfCtx) -> Result<str, str>`;
  there are no closures or dynamic dispatch in the workflow context.
- `run_workflow` is a single worker pass: it starts or re-attaches, claims,
  replays, and returns `Sleeping` when the handler parks. A scheduler drives
  due runs with `durable.execution.tick` or by calling `run_workflow` again.
- Reserved effect names (`__state`, `__input`, `__version`, `__output`,
  `__error`, `__rollback`) are hidden from `WorkflowHistory.steps`.
- Rollback checkpoints are recorded as `rollback:<name>` steps; compensations
  as `compensate:<name>` steps.
- `invoke_action` uses a separate run key `action:<workflow>:<key>` so action
  effects do not collide with workflow steps.
