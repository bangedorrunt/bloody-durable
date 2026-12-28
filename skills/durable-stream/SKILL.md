---
name: durable-stream
description: Builds and reviews durable streams, HTTP/SSE endpoints, the WebSocket bridge, typed clients, and subscriptions with the bloody-durable durable.stream package. Use when a task involves append-only logs, offsets, producers, JSON mode, forks, TTL, SSE, WebSockets, webhooks, or the __ds subscription control plane.
---

# durable.stream

## Overview

`durable.stream` implements the Durable Streams protocol in pure Blood: a
deterministic in-memory/file-backed engine, HTTP server layers, a WebSocket
bridge, a typed client, and the `__ds` subscription control plane.

Read the full guide at
[`docs/guides/durable-streams.md`](../../docs/guides/durable-streams.md) and
the package reference at [`durable/stream/README.md`](../../durable/stream/README.md).

## When to use

- Append-only event logs, replayable journals, or session capture streams.
- Catch-up, long-poll, or SSE reads.
- An HTTP server or client for the Durable Streams protocol.
- A WebSocket stream bridge on `/ws/{stream-path}` using `ws_serve`.
- Pull-wake workers or Ed25519-signed webhook fan-out.
- Producers with idempotent dedupe, epoch fencing, and sequence gaps.

**Do NOT use when:**

- You need job leases, retries, parks, or workflow replay; use
  `durable.execution` or `durable.workflow` on top of streams.
- You need a hosted stream service or WebSocket TLS/auth; the bridge is a
  separate local listener with no TLS or per-stream auth.

## Workflow

### 1. Pick the engine

- Tests and examples: `durable.stream.Engine.new_memory()`.
- Persistence: `durable.stream.Engine.new_file(root)`; streams live under
  `<root>/streams/<id>/...` with atomic metadata and an append-only log.

### 2. Create, append, and read

```blood
let e: durable.stream.Engine = durable.stream.Engine.new_memory()
let _ = durable.stream.Engine.create(
    mut e,
    "events/a".clone(),
    durable.stream.CreateOptions {
        content_type: .Some("text/plain".clone()),
        ..durable.stream.CreateOptions.empty()
    },
    1000u64,
)?
let _ = durable.stream.Engine.append(
    mut e,
    "events/a".clone(),
    std.bytes.of_str("hello".clone()),
    durable.stream.AppendOptions {
        content_type: .Some("text/plain".clone()),
        ..durable.stream.AppendOptions.empty()
    },
    1001u64,
)?
let r: durable.stream.ReadOutcome = durable.stream.Engine.read(
    mut e,
    "events/a".clone(),
    durable.stream.ReadOptions.catch_up(.None),
    1002u64,
)?
```

Use `ReadOptions.catch_up`, `ReadOptions.long_poll`, and `ReadOptions.sse`.
Resume from `ReadOutcome.next_offset` or `cursor`.

### 3. Use offsets and producers correctly

- Format/parse offsets with `format_offset`, `parse_offset`,
  `compare_offsets`, `offset_add`, and `offset_after_record`.
- Sentinels are `-1` (begin) and `now`.
- For idempotent appends, set `producer_id`, `producer_epoch`, and
  `producer_seq` in `AppendOptions`. Repeats dedupe; stale epochs fail with
  `stale_epoch`; gaps fail with `producer_gap`.
- Use `AppendOptions.seq` for `Stream-Seq` strict ordering.

### 4. Serve HTTP and SSE

- `DurableStreamsApp` is the buffered `http.App` layer, including `__ds`
  subscription routes. Its SSE path sends the current batch plus control
  events and closes.
- `DurableStreamsShared.New(root, seed, base_url)` holds the engine,
  subscription state, and live SSE map. Provide it before
  `DurableStreamsExchange` or `DurableStreamsWorker`. The `base_url` sets the
  host prefix for absolute `Location` headers.
- `DurableStreamsExchange` is the zero-argument streaming `http.Exchange` layer
  for live SSE. Pair it with `http.serve_exchange` and a small `tick_ms`.
- `DurableStreamsWorker` offloads every Exchange route to an
  `http.WorkerPool` through `http.WorkerLane.FromPool(pool)`, which keeps
  long-poll requests from blocking the reactor.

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

Pass an empty root for memory or a directory for persistence. Try live SSE
with `curl -N 'http://127.0.0.1:8080/demo?offset=now&live=sse'`.

### 5. Add the WebSocket bridge

`ws_serve(port)` upgrades `GET /ws/{stream-path}` on `127.0.0.1:<port>`; text
and binary frames append bytes to the stream, and new stream bytes return as
binary frames. It needs `DurableStreamsShared` and `std.tasks.Tasks` (for
example `PoolTasks`). Use `ws_stream_url(host_port, path)` and
`ws_request_stream_path` for path mapping; `http.WsConn` is the client.
`WsStreamConfig` sets poll interval, frame limit, and handshake limit. Start it
in a task beside the HTTP server (see `durable/deploy/server.blood`).

### 6. Use the client and subscriptions

```blood
let c: durable.stream.Client = durable.stream.Client.new("http://127.0.0.1:8080".clone())
let _ = durable.stream.Client.create(
    c,
    "events/a".clone(),
    durable.stream.CreateOptions {
        content_type: .Some("text/plain".clone()),
        ..durable.stream.CreateOptions.empty()
    },
)?
```

Client methods cover `create`, `append`, `close`, `head`, `read`, `sse`,
`delete`, and subscription endpoints (`put_subscription`, `get_subscription`,
`delete_subscription`, `add_subscription_streams`,
`remove_subscription_stream`, `claim`, `ack`, `callback`, `release`, `jwks`).

Subscription configs are JSON:

- Pull-wake:
  `{"type":"pull-wake","pattern":"events/*","wake_stream":"wake/pool","lease_ttl_ms":5000}`
- Webhook:
  `{"type":"webhook","pattern":"events/*","webhook":{"url":"https://hooks.example.com/hook"},"lease_ttl_ms":5000}`

Claim returns `wake_id`, `generation`, and `token`. Ack with the token and
stream offsets; stale tokens/generations are fenced. Webhook callbacks are
Ed25519-signed and auto-ack on `{"done":true}`.

### 7. Test

Use `http.Call.Loopback` with `DurableStreamsApp` and a stub client config for
socket-free tests. Run `blood test durable.stream`.

## Checklist

- [ ] Offsets use helpers, not hand-rolled formatting.
- [ ] Reads resume from `next_offset` or `cursor`.
- [ ] Producer headers are set for idempotent appends.
- [ ] Live SSE uses `DurableStreamsExchange`; buffered SSE uses
  `DurableStreamsApp`.
- [ ] Subscription configs include the required `pattern`/`streams` and
  `wake_stream` or `webhook.url`.
- [ ] WebSocket bridge uses `DurableStreamsShared` and `std.tasks.Tasks`;
  paths start with `/ws/`.
- [ ] `blood test durable.stream` passes.

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Using `DurableStreamsApp` for long-lived live SSE | Use `DurableStreamsShared.New` and `DurableStreamsExchange` with `DurableStreamsWorker`, a `http.WorkerPool`, and `http.serve_exchange` |
| Reusing an old offset after a fork | Read from the fork's `next_offset`; inherited data comes first |
| Expecting `head` to slide TTL | TTL slides on reads/writes, not `head` |
| Claiming a wake twice | A second worker gets `ALREADY_CLAIMED`; ack or release first |
| Forgetting `lease_ttl_ms` bounds | Must be between 1000 and 600000 ms |
| Assuming built-in TLS/auth | Terminate TLS in front; stream-level auth is the embedding server's job |
