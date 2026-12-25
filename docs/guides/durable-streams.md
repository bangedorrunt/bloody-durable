# Durable streams

`durable.stream` implements the Durable Streams protocol in pure Blood: an
append-only stream engine, the HTTP wire protocol, an `http.App` server layer,
a streaming `http.Exchange` layer for live SSE, a typed HTTP client, and the
`__ds` subscription/wakeup control plane.

Use it when you need an append-only log, a replayable journal, an event feed,
an SSE endpoint, or reliable webhook fan-out. If you need job state, leases,
retries, or workflow replay, put `durable.execution` or `durable.workflow` on
top.

## Engine quick start

```blood
let e: durable.stream.Engine = durable.stream.Engine.new_memory()
let created: durable.stream.CreateOutcome = durable.stream.Engine.create(
    mut e,
    "demo/events".clone(),
    durable.stream.CreateOptions {
        content_type: .Some("text/plain".clone()),
        ..durable.stream.CreateOptions.empty()
    },
    1000u64,
)?
let a1: durable.stream.AppendOutcome = durable.stream.Engine.append(
    mut e,
    "demo/events".clone(),
    std.bytes.of_str("hello ".clone()),
    durable.stream.AppendOptions {
        content_type: .Some("text/plain".clone()),
        ..durable.stream.AppendOptions.empty()
    },
    1001u64,
)?
let a2: durable.stream.AppendOutcome = durable.stream.Engine.append(
    mut e,
    "demo/events".clone(),
    std.bytes.of_str("world".clone()),
    durable.stream.AppendOptions {
        content_type: .Some("text/plain".clone()),
        ..durable.stream.AppendOptions.empty()
    },
    1002u64,
)?
let r: durable.stream.ReadOutcome = durable.stream.Engine.read(
    mut e,
    "demo/events".clone(),
    durable.stream.ReadOptions.catch_up(.None),
    1003u64,
)?
```

`Engine.new_memory()` is ideal for tests. `Engine.new_file(root)` persists
streams under `<root>/streams/<id>/...` with atomic metadata writes and an
append-only record log; reopening the engine recovers existing streams.

Core engine methods:

| Method | Purpose |
| --- | --- |
| `Engine.create` | Create a stream, idempotently validate config, or fork an existing stream |
| `Engine.append` | Append bytes, optionally close atomically, enforce `Stream-Seq`, or use producer headers |
| `Engine.read` | Catch-up, long-poll, or SSE read from an offset/cursor |
| `Engine.head` | Read metadata without touching TTL |
| `Engine.close` | Mark a stream closed |
| `Engine.delete` | Soft-delete a stream and cascade GC |
| `Engine.sse_body` | Build a buffered SSE body for the current batch |
| `Engine.sse_live_open` / `Engine.sse_live_step` | Open and advance a live SSE connection |

## Offsets, cursors, and reads

Offsets are 20-digit zero-padded strings that sort lexicographically. Use the
helpers in `durable.stream.offsets` instead of formatting numbers by hand:

- `format_offset(n)` / `parse_offset(s)`
- `compare_offsets(a, b)`, `offset_lt`, `offset_le`
- `offset_add(offset, delta)`
- `offset_after_record(record)`
- `is_begin_sentinel` (`-1`) and `is_now_sentinel` (`now`)

Read modes are selected with `ReadOptions`:

```blood
// Catch up from the beginning (or a specific offset).
let all: durable.stream.ReadOutcome = durable.stream.Engine.read(
    mut e, "demo/events".clone(), durable.stream.ReadOptions.catch_up(.None), 1003u64)?

// Long-poll until data arrives or the timeout elapses (default 25 s).
let polled: durable.stream.ReadOutcome = durable.stream.Engine.read(
    mut e,
    "demo/events".clone(),
    durable.stream.ReadOptions.long_poll(.Some("now".clone()), .None, 25000u64),
    1004u64)?

// SSE read options (used by the HTTP layer).
let sse_opts: durable.stream.ReadOptions = durable.stream.ReadOptions.sse(.None, .None)
```

`ReadOutcome` carries `body`, `next_offset`, `up_to_date`, `closed`, `etag`,
`content_type`, `cursor`, and `not_modified`. Pass the previous `next_offset`
or `cursor` on the next read to resume without gaps.

## Producers and idempotency

`AppendOptions` supports producer headers for exactly-once-style appends:

```blood
let opts: durable.stream.AppendOptions = durable.stream.AppendOptions {
    content_type: .Some("text/plain".clone()),
    producer_id: .Some("worker-1".clone()),
    producer_epoch: .Some(1u64),
    producer_seq: .Some(1u64),
    ..durable.stream.AppendOptions.empty()
}
let out: durable.stream.AppendOutcome = durable.stream.Engine.append(
    mut e, "demo/events".clone(), std.bytes.of_str("payload".clone()), opts, 1005u64)?
```

Behavior to rely on:

- Repeating the same `(producer_id, producer_epoch, producer_seq)` is
  deduplicated and returns `duplicate == true`.
- A stale epoch is rejected with `stale_epoch`; a sequence gap is rejected
  with `producer_gap` and reports `expected_seq` / `received_seq`.
- Closing a producer and starting a new epoch is supported.
- `AppendOptions.seq` maps to `Stream-Seq` for strict ordering.

## JSON mode

Set a JSON content type to enable JSON mode. A JSON array body is flattened
one level into messages, with boundaries preserved so reads can reconstruct
the array. Empty-array PUTs are supported. Binary content is automatically
base64-encoded in SSE events.

```blood
let opts: durable.stream.CreateOptions = durable.stream.CreateOptions {
    content_type: .Some("application/json".clone()),
    ..durable.stream.CreateOptions.empty()
}
let _ = durable.stream.Engine.create(mut e, "events/json".clone(), opts, 1006u64)?
let _ = durable.stream.Engine.append(
    mut e,
    "events/json".clone(),
    std.bytes.of_str("[{\"kind\":\"a\"},{\"kind\":\"b\"}]".clone()),
    durable.stream.AppendOptions {
        content_type: .Some("application/json".clone()),
        ..durable.stream.AppendOptions.empty()
    },
    1007u64,
)?
```

## Forks, TTL, close, and delete

- **Fork**: create a new stream with `fork_from` and `fork_offset` (plus
  optional `fork_sub_offset` for JSON message refinement). The fork inherits
  data up to the fork point and continues with independent offsets and
  producer state.
- **TTL**: set `ttl_seconds` or `expires_at_ms` on create. Expiry slides on
  reads and writes, not on `head`.
- **Close**: `Engine.close` or `AppendOptions { closed: true, .. }` marks the
  stream closed; later appends fail with `closed`.
- **Delete**: `Engine.delete` soft-deletes and cascades GC. Reads return
  `gone`; a deleted path can be recreated.

```blood
let fork: durable.stream.CreateOutcome = durable.stream.Engine.create(
    mut e,
    "demo/fork".clone(),
    durable.stream.CreateOptions {
        fork_from: .Some("demo/events".clone()),
        fork_offset: .Some(durable.stream.format_offset(6u64)),
        ..durable.stream.CreateOptions.empty()
    },
    1008u64,
)?
```

## HTTP server

There are two server layers:

- `DurableStreamsApp` is an `http.App` layer. It handles the full protocol,
  including `__ds` subscription routes. Its SSE path sends the current batch
  plus control events and closes.
- `DurableStreamsExchange` is a streaming `http.Exchange` layer for live SSE.
  Pair it with `http.serve_exchange` and a small `tick_ms` so open SSE
  connections are polled for new data and reconnect deadlines.

A complete runnable server is in
[`examples/server/main.blood`](../../examples/server/main.blood):

```blood
pub fn main() needs { std.sys.Stdio, std.sys.Net, std.sys.Poll, std.sys.Clock, std.sys.Fs }
    fails { std.sys.IoError, http.RouteConflict } {
    let seed: [u8; 32] = [7u8; 32]
    provide {
        std.sys.Host,
        std.tasks.Tasks = std.tasks.PoolTasks,
        http.DnsLookup,
        durable.stream.DurableStreamsExchange("", seed, "http://127.0.0.1:8080"),
        http.Client.Live,
        http.Ticker.None,
        http.SseHub.None,
        http.WorkerLane.None,
        http.PipeLane.None,
    } {
        http.serve_exchange(8080u16, http.ServeOptions { tick_ms: .Some(5u64), drain_ms: 5000u64 })?
    }
}
```

Pass an empty root for an in-memory engine, or a directory to persist streams
and subscriptions. The server exposes:

| Area | Endpoints |
| --- | --- |
| Streams | `PUT /{path}`, `POST /{path}`, `GET /{path}`, `HEAD /{path}`, `DELETE /{path}` |
| Subscriptions | `PUT/GET/DELETE /__ds/subscriptions/{id}`, `POST /__ds/subscriptions/{id}/streams`, `DELETE /__ds/subscriptions/{id}/streams/{path}` |
| Subscription actions | `POST /__ds/subscriptions/{id}/claim`, `/ack`, `/callback`, `/release` |
| Keys | `GET /__ds/jwks.json` |

Important headers include `Stream-Next-Offset`, `Stream-Cursor`,
`Stream-Up-To-Date`, `Stream-Closed`, `ETag`, `Location`, and
`Cache-Control: no-store`. Errors are JSON bodies with stable codes such as
`not_found`, `gone`, `config_mismatch`, `closed`, `producer_gap`,
`stale_epoch`, `invalid_offset`, and `invalid_body`.

## HTTP client

`Client` is a typed wrapper over `http.Call`:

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
let _ = durable.stream.Client.append(
    c,
    "events/a".clone(),
    std.bytes.of_str("hello".clone()),
    durable.stream.AppendOptions {
        content_type: .Some("text/plain".clone()),
        ..durable.stream.AppendOptions.empty()
    },
)?
let r: durable.stream.ReadOutcome = durable.stream.Client.read(
    c, "events/a".clone(), durable.stream.ReadOptions.catch_up(.None))?
```

Client methods cover `create`, `append`, `close`, `head`, `read`, `sse`,
`delete`, and the subscription endpoints (`put_subscription`,
`get_subscription`, `delete_subscription`, `add_subscription_streams`,
`remove_subscription_stream`, `claim`, `ack`, `callback`, `release`, `jwks`).

For socket-free tests, provide `http.Call.Loopback` together with
`DurableStreamsApp` and a stub client config. See
[`durable/stream/server_tests.blood`](../../durable/stream/server_tests.blood).

## Subscriptions and webhooks

Subscriptions are configured as JSON and stored under `__ds`. There are two
types:

- `pull-wake`: appends to matching streams write wake records to a wake
  stream. Workers claim a wake, read the streams, then ack or release.
- `webhook`: matching appends trigger Ed25519-signed HTTP callbacks with retry
  and auto-ack when the callback returns `{"done":true}`.

Pull-wake example:

```blood
let cfg: str = "{\"type\":\"pull-wake\",\"pattern\":\"events/*\",\"wake_stream\":\"wake/pool\",\"lease_ttl_ms\":5000}"
let (status, body) = durable.stream.Client.put_subscription(c, "sub-1".clone(), cfg)?
let (claim_status, claim_body) = durable.stream.Client.claim(c, "sub-1".clone(), "worker-1".clone())?
```

The claim response contains `wake_id`, `generation`, and `token`. Ack with a
body shaped like:

```json
{
  "wake_id": "wake-1",
  "generation": 1,
  "acks": [{ "stream": "events/a", "offset": "00000000000000000003" }],
  "done": true
}
```

A stale token or generation is rejected with `FENCED`; a second worker
claiming an active wake gets `ALREADY_CLAIMED`. Lease expiry and release are
handled by the subscription engine. Webhook subscriptions are configured with
`{"type":"webhook","pattern":"events/*","webhook":{"url":"https://hooks.example.com/hook"},"lease_ttl_ms":5000}`.

## SSE

Live SSE follows protocol §5.8:

- Connect at the tail (`offset=now`) or a specific offset.
- The server sends an initial `control` event, then `data` + `control` on
  appends, and a closure event when the stream closes.
- Connections have a reconnect deadline (default 60 s, configurable with
  `timeout` seconds or `timeout_ms`); clients reconnect from the last
  `streamNextOffset`.
- Forked streams deliver inherited data first, then fork data.
- Binary content is base64-encoded automatically.

Try the example server with:

```sh
curl -N 'http://127.0.0.1:8080/demo?offset=now&live=sse'
```

## Limits and notes

- The engine is deterministic: time is passed in as `now_ms`; no wall clock
  or randomness inside the engine.
- Long-poll reads wait in 5 ms `Clock.sleep` steps until data arrives or the
  timeout elapses.
- `DurableStreamsExchange` keeps connections open and polls on the
  `serve_exchange` tick. `DurableStreamsApp` SSE sends the current batch plus
  control events and closes.
- Webhook retries back off from 1 s to 60 s with jitter and continue until
  delivery succeeds or the subscription is deleted.
- Webhook delivery runs synchronously while the server state lock is held; a
  webhook target that calls back into the same server can deadlock. Deliver to
  a separate worker/server or out of band when callbacks re-enter the server.
- Subscription tokens and JWKS are implemented; stream-level authorization is
  left to the embedding server.
- TLS is not built in; terminate TLS in front of the server or wrap the
  `http` layer.

## Testing

```sh
blood test durable.stream
```

The suite covers engine behavior, loopback HTTP server/client and exchange
behavior, `pkg/verify` models (`StreamSpec`, `SubSpec`), mutation gates, and
property tests. See
[`durable/stream/README.md`](../../durable/stream/README.md) for the full
breakdown.
