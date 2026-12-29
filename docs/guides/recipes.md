# Recipes

Short, copyable patterns adapted from the Rivet guide topics. Each recipe
links to the package guide for the full API.

## Durable actor workflow

Use actor workflow mode when a process has named steps, sleeps, signals, and
per-key state, and must replay safely after a retry or restart.

```blood
fn step_ok(input: str) -> Result<str, durable.actors.ActorError> {
    .Ok("out:${input}")
}

fn hello(mut ctx: durable.actors.WorkflowContext) -> Result<str, durable.actors.ActorError> {
    let a: str = ctx.step("greet".clone(), ctx.input.clone(), step_ok)?
    let b: str = ctx.step("shout".clone(), a.clone(), step_ok)?
    .Ok("${a}|${b}")
}

fn hello_action(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError> {
    .Ok(ctx.state.clone())
}

provide { std.sys.Clock.Live, std.sys.MemFs } {
    let rt: durable.actors.ActorRuntime = durable.actors.ActorRuntime.new_file("/var/lib/app/actors".clone())
    let def: durable.actors.ActorDef = durable.actors.ActorDef {
        actor_type: "HelloFlow".clone(), workflow: true, ..durable.actors.ActorDef.default()
    }
    let behavior: durable.actors.ActorBehavior = durable.actors.ActorBehavior {
        run: hello, ..durable.actors.ActorBehavior.actions(hello_action)
    }
    let _ = durable.actors.ActorRuntime.define(mut rt, def, behavior)?
    let a: durable.actors.ActorRef = durable.actors.ActorRuntime.get_or_create(
        mut rt, "HelloFlow".clone(), ["wf-1".clone()], "".clone(), 1000u64)?
    let h: durable.actors.ActorWorkflowHistory = durable.actors.ActorRuntime.start_workflow(
        mut rt, "HelloFlow".clone(), a.actor_id.clone(), "in".clone(), 1000u64)?
}
```

After a restart, redefine the actor and call `resume_workflow`, `tick`, or
`signal_workflow`. Completed steps replay from the actor record. Each step
runs once even when the handler replays. See
[Durable workflows guide](durable-workflows.md).

## Legacy WfCtx workflow

Keep `durable.workflow` for existing `WfCtx` code over `durable.execution`.

```blood
fn legacy_step(input: str) -> Result<str, str> {
    .Ok("out:${input}")
}

fn legacy_hello(mut ctx: durable.workflow.WfCtx) -> Result<str, str> {
    let a: str = ctx.step("greet", "world", legacy_step)?
    let b: str = ctx.step("shout", a.clone(), legacy_step)?
    .Ok("${a}|${b}")
}

let e: durable.execution.Engine = durable.execution.Engine.new_memory()
let def: durable.workflow.WorkflowDef = durable.workflow.workflow_def("hello".clone(), "".clone())
let res: durable.workflow.WorkflowResult = durable.workflow.run_workflow(
    mut e, def, "wf-1".clone(), "in".clone(), 1000u64, legacy_hello)?
```

See [Durable workflows guide](durable-workflows.md).

## Agent session with tools and subagents

Add an `AgentDef` to `ActorHost.New`, provide `HostWorkflowHandler` (use
`HostWorkflowHandler.Empty` when no workflow actors are registered) and a
`ToolExecutor` layer, and send prompts with an idempotency key:

```sh
curl -X POST http://127.0.0.1:8081/agents/echo/sessions/s1/steer -d 'be brief'
curl -X POST http://127.0.0.1:8081/agents/echo/sessions/s1/prompt \
  -H 'Idempotency-Key: r1' -d 'find x'
curl http://127.0.0.1:8081/agents/echo/sessions/s1
curl -N 'http://127.0.0.1:8081/actors/AgentSession/echo:s1/streams/events?offset=now&live=sse'
curl -X POST http://127.0.0.1:8081/agents/echo/sessions/s1/children \
  -d '{"child_agent":"echo","child_session":"c1","request_id":"child1","input":"child task"}'
```

Repeat the same `Idempotency-Key` and input to replay without a model call.
Change the input for the same key to get `409 history_diverged`; a second prompt
while one is in flight gets `409 session_busy`. Use `/abort` to stop a running
prompt and mark the snapshot aborted. With `std.tasks.Tasks.width() > 1` it
cancels an in-flight model HTTP call; tool calls already running finish first,
and single-width schedulers stop before the next round. The session keeps at
most 256 messages and 64 queued steers, dropping the oldest. It broadcasts
delta, message, and error events; `HostExchange` projects them to actor streams.
See [Host services guide: agent sessions](host-services.md#agent-sessions).

## Human-in-the-loop approval

Park a workflow on a signal, then resume it when a person or another service
approves.

```blood
fn approval(mut ctx: durable.workflow.WfCtx) -> Result<str, str> {
    let a: str = ctx.step("prep", "order", step_ok)?
    match ctx.wait_for("approve", 5000u64) {
        .Some(v) => .Ok("${a}:${v}"),
        .None => .Ok("waiting"),
    }
}

let parked: durable.workflow.WorkflowResult = durable.workflow.run_registered(
    mut e, reg.clone(), "approval".clone(), "wf-2".clone(), "in".clone(), 1000u64, approval)?

let _ = durable.workflow.signal_workflow(
    mut e, "wf-2".clone(), "approve".clone(), "yes".clone(), 1100u64)?

let resumed: durable.workflow.WorkflowResult = durable.workflow.run_registered(
    mut e, reg.clone(), "approval".clone(), "wf-2".clone(), "in".clone(), 1100u64, approval)?
```

The parked result has `status == .Sleeping` and `until_ms`. A scheduler can
poll `query_workflow` or call `run_workflow` when the deadline or signal
arrives. For lower-level runs, use `Engine.signal` and
`RunCtx.await_signal`. See [Durable workflows guide](durable-workflows.md).

## Scheduled cron jobs

Parse a 5-field UTC schedule and plan the next firing. The scheduler owns the
loop and the `last_fired_ms` state.

```blood
let last_fired_ms: Option<u64> = .None
let now_ms: u64 = 1700000000000u64
// e, opts, policy, and handler come from the surrounding scheduler.
match durable.execution.parse_cron("*/15 9-17 * * MON-FRI") {
    .Ok(schedule) => {
        let fire: Option<durable.execution.CronFire> = durable.execution.plan_cron_tick(
            "nightly-report".clone(),
            schedule,
            .Skip { grace_ms: 300000u64 },
            last_fired_ms,
            now_ms,
        )
        match fire {
            .Some(f) => {
                let _ = durable.execution.execute_run(
                    mut e, f.key.clone(), f.tick_ms, opts.clone(), policy, handler)?
                last_fired_ms = .Some(f.tick_ms)
            },
            .None => {},
        }
    },
    .Err(err) => {
        std.sys.Stdio.eprintln("cron error: ${err}")
    },
}
```

`fire_key(name, tick_ms)` gives each tick a deterministic run key, so a
restarted scheduler does not double-start the same tick. Use `.Latest` to run
the latest missed tick after downtime, or `.Skip { grace_ms }` to skip stale
ticks. See [Durable execution guide](durable-execution.md).

## Realtime stream over HTTP and SSE

Serve the Durable Streams protocol with live SSE:

```blood
pub fn main() needs { std.sys.Stdio, std.sys.Net, std.sys.Poll, std.sys.Clock, std.sys.Fs }
    fails { std.sys.IoError, http.RouteConflict, http.WorkerLimitExceeded } {
    let seed: [u8; 32] = [7u8; 32]
    provide {
        std.sys.Host,
        std.tasks.Tasks = std.tasks.PoolTasks,
        http.DnsLookup,
        durable.stream.DurableStreamsShared.New("", seed, "http://127.0.0.1:8080"),
        durable.stream.DurableStreamsWorker,
        http.Client.Live,
        http.Ticker.None,
        http.SseHub.None,
        http.PipeLane.None,
    } {
        let pool: http.WorkerPool = http.WorkerPool.new(http.WorkerConfig {
            offload: http.OffloadOptions { max_in_flight: 32u64 },
            workers: 4u64,
            max_response_bytes: 0u64,
        })?
        defer pool.release()
        scope {
            let t_pool = fork { pool.run() }
            defer {
                pool.close()
                let _ = std.tasks.Task.join_ok<()>(move t_pool)
            }
            provide {
                durable.stream.DurableStreamsExchange,
                http.WorkerLane.FromPool(pool),
            } {
                http.serve_exchange(8080u16, http.ServeOptions { tick_ms: .Some(5u64), drain_ms: 5000u64 })?
            }
        }
    }
}
```

Append from a client or another process, then read live:

```sh
curl -N 'http://127.0.0.1:8080/demo?offset=now&live=sse'
```

The server sends an initial `control` event, `data` + `control` on appends,
and a closure event when the stream closes. Clients reconnect from the last
`streamNextOffset` before the reconnect deadline. See
[Durable streams guide](durable-streams.md).

## Reliable webhook fan-out

Create a `webhook` subscription for matching streams. Appends trigger signed
callbacks with retry and auto-ack.

```blood
let cfg: str = "{\"type\":\"webhook\",\"pattern\":\"events/*\",\"webhook\":{\"url\":\"https://hooks.example.com/hook\"},\"lease_ttl_ms\":5000}"
let (status, body) = durable.stream.Client.put_subscription(c, "wh-1".clone(), cfg)?
```

The callback receives a `Webhook-Signature` header. Return `{"done":true}` to
auto-ack; otherwise the delivery is retried with backoff. For pull-based
workers, use a `pull-wake` subscription and the claim/ack/release flow:

```blood
let cfg: str = "{\"type\":\"pull-wake\",\"pattern\":\"events/*\",\"wake_stream\":\"wake/pool\",\"lease_ttl_ms\":5000}"
let (status, body) = durable.stream.Client.put_subscription(c, "sub-1".clone(), cfg)?
let (claim_status, claim_body) = durable.stream.Client.claim(c, "sub-1".clone(), "worker-1".clone())?
```

Ack with the returned `wake_id`, `generation`, and `token`; stale tokens are
fenced. See [Durable streams guide](durable-streams.md).

## Crash recovery and replay

Use a file-backed engine so journal snapshots and per-run journal streams
survive a restart:

```blood
let e: durable.execution.Engine = durable.execution.Engine.new_file("/var/lib/app/runs".clone())
let reports: Vec<durable.execution.RunReport> = durable.execution.recover(
    mut e, now_ms, opts, policy, handler)?
```

`recover` re-drives runs left `Running` and drains due wakes. `tick` drives
only due wakes. Expired leases are reclaimed by `claim_checked`/`expire_lease`;
unknown runs require `reconcile`. A recovered run replays recorded effects from
the journal instead of re-calling them; changed input for a recorded step is
rejected as replay divergence. See
[Durable execution guide](durable-execution.md).

## Statechart-driven flow

Model finite modes with a JSON machine and drive it with the deterministic
actor system:

```blood
let m: xstate.Machine = xstate.machineFromJSON("""
{
  "id": "approval",
  "initial": "draft",
  "states": {
    "draft": { "on": { "submit": { "target": "review" } } },
    "review": { "on": { "approve": { "target": "done" }, "reject": { "target": "draft" } } },
    "done": { "type": "final" }
  }
}
""")?

let sys = xstate.ActorSystem.new()
sys.register("approval", move m)
let root: u64 = sys.spawn("approval", .Null)?
sys.send(root, xstate.Event.new("submit"))
assert sys.run()
assert sys.matches(root, "review")
```

Use `sys.advance(ms)` to fire virtual timers, `sys.executed_names()` to inspect
recorded actions, and `xstate.Machine.to_mermaid(m)` to render the machine.
See [XState guide](xstate.md).

## Composing the packages

A practical layering:

1. **State and process**: `durable.actors` owns keys, actions, SQLite,
   schedules, promises, and workflow mode. An agent session is an
   `AgentSession` actor on the same runtime.
2. **Host and projection**: `durable.host` serves actor and session routes,
   drives `tick`, checks actor stream auth and existence, and projects actor
   events into streams. Provide a `HostWorkflowHandler` layer for workflows and
   a `ToolExecutor` layer for tools.
3. **Transport and log**: `durable.stream` stores events, journals, and live
   progress; the HTTP server exposes streams and SSE.
4. **Low-level job control**: `durable.execution` owns run rows, leases,
   retries, parks, signals, cron planning, and recovery. Legacy
   `durable.workflow` and legacy agent runs use it.
5. **State model**: `xstate` models UI/agent/process modes; drive effects
   through `durable.actors` when they must be durable.

For example, an actor workflow can broadcast progress events, and
`HostExchange` projects them to a stream that an SSE client reads. The actor
record keeps workflow state; the stream carries the observable log.

## Per-actor SQLite with journaled steps

Give each actor its own SQLite database and journal writes and reads inside
handler calls.

```blood
fn handler(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError>
    needs { std.sys.Clock, std.sys.Fs } {
    let _ = durable.sql.step_exec(
        mut ctx, "/data/app".clone(), "insert".clone(),
        "INSERT INTO notes(body) VALUES(?)",
        [durable.sql.SqlValue.text(ctx.input.clone())])?
    let rows: Vec<Vec<durable.sql.SqlValue>> = durable.sql.step_query(
        mut ctx, "/data/app".clone(), "count".clone(),
        "SELECT COUNT(*) FROM notes", [])?
    let count: i64 = if rows.len() > 0u64 && rows[0].len() > 0u64 {
        match rows[0][0] {
            .Int(n) => n,
            _ => 0i64,
        }
    } else {
        0i64
    }
    .Ok("${count}")
}
```

Run `durable.sql.migrate` before the first call to create tables. Replay
returns recorded SQL results without running the statement again. See
[`durable.sql`](../../durable/sql/README.md).

## Journaled LLM tool loop

Run model tool calls as durable Engine effects under `<agent>/<run_id>`.

```blood
let tools: Vec<durable.host.LlmTool> = [
    durable.host.LlmTool.new("lookup".clone(), "Read a value".clone()),
]
let reply: durable.host.LlmReply = durable.host.llm_journaled_tool_loop(
    mut engine,
    agent.clone(),
    "run-1".clone(),
    "find x".clone(),
    tools,
    4u64,
    durable.host.LlmRetry.new(3u64),
    now_ms,
    |name: str, args: str| -> Result<str, str> { .Ok("value") },
)?
```

Repeating the run with the same input replays model rounds and tool results
without calling the endpoint or dispatch. Changed input returns
`history_diverged`. See [Host services guide](host-services.md#llm-helpers).

## WebSocket stream bridge

Expose a stream as a WebSocket endpoint on a separate local port.

```sh
blood build examples_golem.main -o ./golem
./golem serve examples/golem/golem.yaml
# ws://127.0.0.1:8082/ws/chat appends frames to stream "chat"
```

Frames append bytes to the stream; new stream bytes return as binary frames.
In code, call `durable.stream.ws_stream_url(host_port, path)` and
`durable.stream.ws_serve(port)` inside a `provide` with `DurableStreamsShared`
and `std.tasks.Tasks`. See
[Durable streams guide](durable-streams.md#websocket-bridge).
