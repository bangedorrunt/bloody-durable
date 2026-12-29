# Workflows

Rivet workflows are actors with a `run` function. In `bloody-durable`, set
`workflow: true` on an `ActorDef` and give its `ActorBehavior` a `run`
function. The workflow shares the actor key, SQLite file, actions, state,
vars, events, and schedules. The runtime records steps, SQL statements,
sleeps, signals, and retries in the actor record.

This guide follows the [Rivet workflows docs](https://rivet.dev/docs/actors/workflows/).
Use the [Durable actors guide](durable-actors.md) for keys, actions, lifecycle,
connections, schedules, cron, and SQLite.

## Quick start

```blood
fn order_step(input: str) -> Result<str, durable.actors.ActorError> {
    .Ok("order:${input}")
}

fn order_run(mut ctx: durable.actors.WorkflowContext) -> Result<str, durable.actors.ActorError> {
    let item: str = ctx.step("item", ctx.input.clone(), order_step)?
    ctx.sleep("wait", 2000u64)?
    let ok: str = ctx.wait_for("approval", "approve", .None)?
    ctx.set_state("approved")
    .Ok("${item}:${ok}")
}

fn order_action(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    .Ok(ctx.state.clone())
}

provide { std.sys.Clock.Live, std.sys.MemFs } {
    let rt: durable.actors.ActorRuntime = durable.actors.ActorRuntime.new_memory()
    let def: durable.actors.ActorDef = durable.actors.ActorDef {
        actor_type: "OrderFlow",
        initial_state: "new",
        workflow: true,
        ..durable.actors.ActorDef.default()
    }
    let behavior: durable.actors.ActorBehavior = durable.actors.ActorBehavior {
        run: order_run,
        ..durable.actors.ActorBehavior.actions(order_action)
    }
    let _ = durable.actors.ActorRuntime.define(mut rt, def, behavior)?
    let a: durable.actors.ActorRef = durable.actors.ActorRuntime.get_or_create(
        mut rt, "OrderFlow", ["order-1"], "", 1000u64)?
    let started: durable.actors.ActorWorkflowHistory = durable.actors.ActorRuntime.start_workflow(
        mut rt, "OrderFlow", a.actor_id.clone(), "books", 1000u64)?
    assert started.status == "sleeping"
    let woke: durable.actors.ActorWorkflowHistory = durable.actors.ActorRuntime.resume_workflow(
        mut rt, "OrderFlow", a.actor_id.clone(), 3000u64)?
    assert woke.status == "sleeping"
    let done: durable.actors.ActorWorkflowHistory = durable.actors.ActorRuntime.signal_workflow(
        mut rt, "OrderFlow", a.actor_id.clone(), "approve", "yes", 4000u64)?
    assert done.status == "completed"
}
```

## Steps and effects

`ctx.step(name, input, f)` runs a named step once. The runtime records its
output in the workflow effects. On replay, the step returns the recorded output
without calling `f` again. A changed input for the same name returns a
divergence error.

`ctx.try_step(name, input, f)` records a failed result as data. It returns
`WorkflowTryResult { ok, value, error }` instead of failing the run. A replay
returns the recorded failure without calling `f` again.

For side work, `ctx.db_exec`, `ctx.db_exec_script`, `ctx.db_migrate`,
`ctx.db_query`, `ctx.db_scalar_i64`, and `ctx.db_scalar_text` record SQL
effects. Each SQL effect runs once. A replay returns the stored result.

`ctx.broadcast(event, payload)` and `ctx.schedule_after(delay_ms, action,
input)` record effects too. Each broadcasts once and schedules once across
replays.

Steps and SQL effects use call counters stored in the workflow context, not
names inferred from the effect list. This keeps replay stable when a workflow
adds more calls in later versions.

## Sleep and signals

`ctx.sleep(name, duration_ms)` parks the run until the wake time. The runtime
stores the wake time in the sleep effect, so a restart does not move the
deadline. `ctx.sleep_until(name, until_ms)` parks until an absolute time.

`ctx.wait_for(name, signal_id, timeout_ms)` waits for a named signal. With no
timeout, it parks until `signal_workflow` delivers the signal. With a timeout,
it records a deadline. A signal that arrives before the deadline clears the
deadline and wakes the workflow at once. If the deadline passes with no signal,
the wait returns `signal_timeout`.

`signal_workflow(rt, type, id, signal_id, payload, now_ms)` stores the signal
and resumes the workflow when it waits for that signal. Signals stay on the
run until the workflow consumes them.

## State and vars

`ctx.state` and `ctx.set_state` change workflow state. `ctx.vars` and
`ctx.set_vars` change actor vars. Both persist across sleeps, signals, retries,
and restarts. `ctx.key_at(index)` reads one key part.

`ctx.version_at_least("2.0.0")` checks the actor def's `workflow_version`.
Use version checks to keep old runs compatible after code changes.

## Scheduling and restart

`ActorRuntime.tick(rt, now_ms, handler)` calls `ActorSystem.tick` for legacy
timers and schedules, calls `tick_workflows` for due workflows, and fires due
cron jobs. `tick_workflows(rt, now_ms)` resumes workflows whose sleep, retry, or
timeout is due. `resume_workflow` also checks the deadline and signal wait.

After a restart, create a new `ActorRuntime.new_file(root)`, define the same
actor defs and behaviors, then call `tick`, `resume_workflow`, or
`signal_workflow`. The workflow state, effects, signals, SQLite file, vars,
connections, and events load from disk. File storage writes `meta.json`,
`events.json`, and per-actor records under `records/`; a legacy
`actors.json` snapshot also loads. `workflow_history` loads first and shows
status, input, output, error, state, and steps.

## Retries and errors

`ActorDef.workflow_max_attempts` sets the attempt limit.
`workflow_retry_base_ms` and `workflow_retry_cap_ms` set exponential backoff.
Only a real run attempt counts toward the limit. Replay loops after a step,
SQL effect, or sleep do not use up attempts.

When a run fails and attempts remain, the workflow sleeps until the retry time.
Only real attempts count; replay after a step, SQL effect, or sleep does not.
A failed step recorded by `try_step` replays as failed without calling the
step function again. When attempts are used up, the workflow status becomes
`failed`, the error text is stored, and `behavior.on_workflow_error` runs with
the failure message.

## Rollback and checkpoints

`ctx.checkpoint(name, input)` records an effect count under a name. `ctx.rollback(name)`
drops effects recorded after that checkpoint so later code runs them again.
`ctx.rollback` returns `true` when it finds the checkpoint and `false` otherwise.
Checkpoints persist in the actor record.

The legacy [`durable.workflow`](../../durable/workflow/README.md) package keeps
the older `WfCtx`, registry, joins, and LIFO saga API over `durable.execution`.
Use it for existing code. New workflows should use the actor workflow runtime.

## History and inspection

`ActorRuntime.workflow_history(rt, type, id)` returns
`ActorWorkflowHistory { actor_type, actor_id, version, status, input, state,
output, error, steps }`. Each step has name, kind, status, output, error,
attempts, and time. Status values are `pending`, `running`, `sleeping`,
`completed`, `failed`, and `cancelled`.

`ActorRef.view(rt)` shows `workflow_status` and `workflow_until_ms`.
`cancel_workflow(rt, type, id, now_ms)` stops an unfinished run.

## Workflow actions

Workflow actors still have actions. Call them with `ActorRef.action` or
`dispatch`. Actions use the actor state, vars, SQLite file, and records. Use
actions to inspect progress, apply admin changes, or return workflow state.

## Limits

- `run_workflow` is not a hosted worker. A host must call `tick` or
  `resume_workflow` with time.
- A handler replays from the start at each effect and wait. Keep local work
  deterministic and use `step`, SQL effects, or explicit counters for
  external work.
- There is no hosted dashboard, control plane, or JavaScript worker.
- Rollback uses the recorded checkpoint counts. It does not undo external side
  effects that already ran. Record a compensation step for those.

## Testing

```sh
blood test durable.actors
blood run examples_rivet_live.main
```

`rivet_tests.blood` covers workflow steps, sleep, signals, signal deadlines,
SQL effects, retry attempt counting, state merge at waits, side-effect replay,
state, vars, and restarts. The live example adds bundle files, lazy SQLite
fork, transaction, and read-only cache checks.
`durable/workflow/verify_tests.blood` covers the legacy workflow engine model.
