# Recipes

Short, copyable patterns adapted from the Rivet guide topics. Each recipe
links to the package guide for the full API.

## Durable multi-step workflow

Use `durable.workflow` when a process has named steps and must replay safely
after a retry or crash.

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

If the handler fails, call `run_workflow` again with the same key and input;
completed steps replay from the journal instead of running again. A completed
run returns its recorded result. See
[Durable workflows guide](durable-workflows.md).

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

1. **Transport and log**: `durable.stream` stores events, journals, and live
   progress; the HTTP server exposes streams and SSE.
2. **Job control**: `durable.execution` owns run rows, leases, retries,
   parks, signals, cron planning, and recovery.
3. **Business process**: `durable.workflow` adds named workflows, `WfCtx`
   steps, replay, sagas, and history.
4. **State model**: `xstate` models UI/agent/process modes; drive effects
   through `durable.execution` or `durable.workflow` when they must be
   durable.

For example, a workflow can append progress events to a `durable.stream`
stream, while a separate SSE server streams those events to clients. The
workflow's steps remain journaled in `durable.execution`, and the stream is
just the observable projection.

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
