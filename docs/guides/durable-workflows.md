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
`WorkflowTryResult { ok, value, error, code }` instead of failing the run. A
replay returns the recorded failure without calling `f` again.

`ctx.step_with(name, input, opts, f)` and `ctx.try_step_with(...)` accept
`WorkflowStepOptions { max_retries, retry_backoff_base_ms,
retry_backoff_max_ms, timeout_ms, retry_on_timeout }`. Retry waits park the
run until the computed wake time. A timeout deadline is fixed from workflow
`now_ms` and stays fixed on replay. `WorkflowStepOptions.with_retries` and
`WorkflowStepOptions.with_timeout` build common settings.

For side work, `ctx.db_exec`, `ctx.db_exec_script`, `ctx.db_migrate`,
`ctx.db_query`, `ctx.db_scalar_i64`, and `ctx.db_scalar_text` record SQL
effects. A replay returns the stored result. The runtime saves a pending SQL
effect before it runs the statement and saves the result after. A crash
between those saves repeats the statement, so workflow SQL is at least once;
write idempotent SQL when a retry matters.

`ctx.broadcast(event, payload)` and `ctx.schedule_after(delay_ms, action,
input)` record effects too. Each broadcasts once and schedules once across
replays.

Steps, waits, and SQL effects key records by kind, scope, name, and
occurrence. A loop iteration or branch gets its own scope, so repeated step
and sleep names do not collide. Sequential calls with the same name get
increasing occurrences. SQL effects still use per-run call counters stored in
the workflow context, not names inferred from the effect list. This keeps
replay stable when a workflow adds more calls in later versions.

Step input, sleep duration or deadline, signal name or timeout, SQL request,
and queue wait settings reject changes on replay with a divergence error.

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

## Queues

`ctx.queue_next(name, queue)` waits for one message from a named actor queue.
`ctx.queue_next_timeout(name, queue, timeout_ms)` returns `.None` after the
timeout. `ctx.queue_next_batch(name, queue, max, timeout_ms)` takes up to `max`
messages. `ctx.queue_next_any(name, queues, timeout_ms)` and
`ctx.queue_next_batch_any(name, queues, max, timeout_ms)` watch several queues.

The queue belongs to the actor record. `ActorRuntime.queue_send(rt, type, id,
queue, body, now_ms)` stores a message and wakes a workflow that waits on that
queue. `queue_send_with` and `start_workflow_with`, `resume_workflow_with`,
`signal_workflow_with`, and `tick_workflows_with` take a run closure so a host
can run workflows with its own handler. `ActorCtx.queue_send` adds a message
from an ordinary action.

## Join, race, and loops

`ctx.join(name, branches)` runs `Vec<WorkflowBranch>` in order and returns
`Vec<WorkflowBranchResult>`. `WorkflowBranch.new(name, input, run)` makes a
branch. `ctx.race(name, branches)` returns the first completed
`WorkflowBranchResult`; losing branches keep their wait state on replay.
`ctx.scoped_loop(name, max_iterations, body)` calls
`body(ctx, index) -> Result<WorkflowLoopAction, ActorError>` with a fresh
effect scope per iteration until the body returns `.Break` or the limit is
reached. Branches and loop bodies use nested effect scopes.

## State and vars

`ctx.state` and `ctx.set_state` change workflow state. `ctx.vars` and
`ctx.set_vars` change actor vars. Both persist across sleeps, signals, retries,
and restarts. `ctx.key_at(index)` reads one key part.

`ctx.version_at_least("2.0.0")` checks the actor def's `workflow_version`.
Use version checks to keep old runs compatible after code changes.

## Scheduling and restart

`ActorRuntime.tick(rt, now_ms, handler)` calls `ActorSystem.tick` for legacy
timers and schedules, calls `tick_workflows` for due workflows, and fires due
cron jobs. `tick_workflows(rt, now_ms)` resumes workflows whose sleep, retry,
queue, or signal wait is ready or whose timeout is due. `resume_workflow` also
checks the deadline, signal wait, and queue messages.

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
A failed step recorded by `try_step` replays as failed without calling the
step function again. When attempts are used up, the workflow status becomes
`failed`, the error text is stored, and `behavior.on_workflow_error` runs with
the failure message.

## Rollback and compensation

`ctx.checkpoint(name, input)` records an effect count under a name.
`ctx.rollback_checkpoint(name, input)` is an alias. `ctx.rollback(name)` drops
effects recorded after that checkpoint, runs recorded compensation callbacks
for completed rollback steps after the checkpoint in reverse order, and
returns `true` when it finds the checkpoint. It returns `false` otherwise.
Checkpoints persist in the actor record.

`ctx.step_rollback(name, input, handler, f)` runs a step and registers
`handler: fn(str) -> Result<str, ActorError>` for its output. On terminal
failure the runtime calls every uncompensated rollback handler in reverse
effect order, records each result as a `compensate` effect with status,
output, and any error, and appends rollback failure text to the workflow
error. Callbacks receive only the step output and return an output string;
they cannot call host services directly. Callbacks stay best effort for
external systems: the runtime records the result after the callback returns.

The legacy [`durable.workflow`](../../durable/workflow/README.md) package keeps
the older `WfCtx`, registry, joins, and LIFO saga API over `durable.execution`.
Use it for existing code. New workflows should use the actor workflow runtime.

## History and inspection

`ActorRuntime.workflow_history(rt, type, id)` returns
`ActorWorkflowHistory` with actor type and id, version, status, input, state,
output, error, steps, attempts, start and completion times, wait deadline,
signal wait, queue wait, checkpoints, and queue length. Each step has name,
kind, status, output, error, attempts, time, input, scope, occurrence,
until/deadline times, and rollback/compensated flags. Status values are
`pending`, `running`, `sleeping`, `completed`, `failed`, and `cancelled`.
`ActorRuntime.workflow_inspect(rt, type, id)` returns `WorkflowInspection`:
history, pending signals, queued messages, next signal sequence, and rollback
records.

The runtime emits `workflow.started`, `workflow.step`, `workflow.sleeping`,
`workflow.queue`, `workflow.completed`, `workflow.failed`, and
`workflow.cancelled` actor events. Host projection writes them to
`actors/{type}/{id}/events` and event-named streams such as
`actors/{type}/{id}/workflow.step`. `workflow.step` payloads carry `name`,
`kind`, `scope`, `occurrence`, `status`, `attempts`, `error`, `output`,
`until_ms`, and `at_ms`.

`ActorRef.view(rt)` shows `workflow_status` and `workflow_until_ms`.
`cancel_workflow(rt, type, id, now_ms)` stops an unfinished run.

## Workflow actions

Workflow actors still have actions. Call them with `ActorRef.action` or
`dispatch`. Actions use the actor state, vars, SQLite file, and records. Use
actions to inspect progress, apply admin changes, or return workflow state.

## Limits

- A host drives time with `tick`, `tick_workflows`, or host tick. There is no
  hosted worker, dashboard, control plane, JavaScript worker, network actor
  mesh, JWT issuer, permission cards, WASM sandbox, or measured actor density.
- A handler replays from the start at each effect and wait. Keep local work
  deterministic and use `step`, SQL effects, or explicit counters for
  external work.
- Bounds: `MAX_WORKFLOW_EFFECTS` 4096, `MAX_WORKFLOW_REPLAY_STEPS` 8192,
  `MAX_WORKFLOW_QUEUE_MESSAGES` 4096, `MAX_WORKFLOW_QUEUE_MESSAGE_SIZE`
  1048576 bytes, `MAX_WORKFLOW_CHECKPOINTS` 256, `MAX_WORKFLOW_BRANCHES` 64,
  `MAX_WORKFLOW_LOOP_ITERATIONS` 1000000, and `MAX_WORKFLOW_SIGNALS` 256.
  Older checkpoints are trimmed past 256.
- Workflow SQL saves a pending effect before execution and a result after. A
  crash between those saves repeats the statement, so use idempotent SQL.
- Rollback drops recorded effects and calls callbacks. It does not undo
  external side effects. Callbacks take only the step output and run in the
  process.

## Testing

```sh
blood test durable.actors
blood run examples_rivet_live.main
```

`rivet_tests.blood` covers workflow steps, sleep, signals, signal deadlines,
queues, join/race/scoped loops, step retries/backoff/timeouts, rollback
compensation, wait divergence, progress events, inspection, SQL effects,
retry attempt counting, state merge at waits, side-effect replay, state, vars,
and restarts. The live example runs a file-backed runtime through queue wake,
loop scopes, compensation, join/race, progress events, restarts, bundle files,
lazy SQLite fork, transaction, and read-only cache checks.
`durable/workflow/verify_tests.blood` covers the legacy workflow engine model.
