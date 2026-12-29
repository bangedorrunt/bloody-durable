# Durable streams

`durable.stream` implements the Durable Streams protocol in pure Blood: an
append-only stream engine, the HTTP wire protocol, an `http.App` server layer,
a streaming `http.Exchange` layer for live SSE, a typed HTTP client, and the
`__ds` subscription/wakeup control plane.

Use it when you need an append-only log, a replayable journal, an event feed,
an SSE endpoint, or reliable webhook fan-out. If you need job state, leases,
retries, or workflow replay, put `durable.execution` or `durable.workflow` on
top.

Upstream references: [Durable Streams protocol](https://github.com/durable-streams/durable-streams/blob/main/PROTOCOL.md),
[Durable Streams docs](https://durablestreams.com/quickstart), and the
[Blood for Golem streams pages](https://golemcloud.github.io/blood-golem/streams/durable-streams.html).
The pinned source and surface status live in
[`parity/contract.json`](../../parity/contract.json).

## Upstream parity map

| Upstream docs or protocol section | Local coverage |
| --- | --- |
| Quickstart, concepts, §3 overview, §4 stream model, §8 offsets | `Engine.create`, `append`, `read`, `head`, `close`, `delete`; offset helpers in `durable.stream.offsets` |
| Building a server, §5.1 to §5.5 create, append, close, delete, head | `DurableStreamsApp` and `DurableStreamsExchange` with `http.serve_exchange`; `protocol.blood` maps request and response headers |
| §5.6 catch-up reads | `ReadOptions.catch_up`, `Engine.read`, `If-None-Match` / `304` |
| §5.7 long-poll reads | `ReadOptions.long_poll`, `Client.read`, 204 timeout with `Stream-Cursor` |
| §5.8 live SSE | `DurableStreamsExchange`, `Engine.sse_live_open` / `sse_live_step`, `Client.sse`; binary base64 header |
| Fork docs, §4.2 forks | `CreateOptions.fork_from`, `fork_offset`, `fork_sub_offset`, initial `body` and `closed`; `Stream-Forked-From` accepts a root-relative path with or without a leading `/` |
| JSON mode docs, §9.1 JSON mode | One-level array flattening, boundary preservation, JSON-array reads, empty-array PUT, `empty_array` append error |
| §6 subscription APIs, §7 delivery | `SubscriptionEngine`; `__ds` routes for subscriptions, explicit streams, claim, ack, callback, release, and JWKS |
| §10 caching and collapsing | Monotonic cursor generation, ETag and `304`; reads with an ETag use `Cache-Control: public, max-age=60, stale-while-revalidate=300`, reads from `offset=now` use `no-store`; CDN deployment is yours |
| §12 security, §12.7 browser security headers | CORS headers, `X-Content-Type-Options: nosniff`, `Cross-Origin-Resource-Policy: cross-origin`, and `OPTIONS` 204 replies; subscription bearer tokens, Ed25519 webhook signatures, JWKS, webhook URL validation; stream-level auth and TLS stay in the host server |
| §13 IANA port | The example server binds `127.0.0.1:8080`; pick `4437/tcp` in deployment if you want the protocol default |
| `DurableReader` / `DurableWriter` | `durable.stream.DurableReader`, `DurableWriter`, `HttpDurableReader`, `HttpDurableWriter`, `WriterConfig`, `ReaderConfig`; engine-backed and HTTP-backed |

Protocol `streams.protocol`, `streams.subscriptions`, and Golem
`streams.reader-writer` are `full` in the contract. The upstream CLI,
Durable Proxy, Durable State, StreamDB, and StreamFS packages are not included.
For a full surface list, read [Upstream docs parity](upstream-parity.md).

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
| `Engine.read` | Catch-up, long-poll, or SSE read from an offset or cursor |
| `Engine.head` | Read metadata without touching TTL |
| `Engine.close` | Mark a stream closed |
| `Engine.delete` | Delete a stream, soft-delete when forks exist, and cascade cleanup |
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

Treat offsets as opaque in HTTP client code. Persist `next_offset` to resume.
The protocol allows any server to mint offsets; this engine mints decimal
positions.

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
or `cursor` on the next read to resume without gaps. Catch-up reads set
`up_to_date` when the response reaches the tail.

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
  deduplicated and returns `duplicate == true` with status `204` over HTTP.
- A stale epoch returns `AppendOutcome.status == 403` and the current
  `producer_epoch`. A sequence gap returns `status == 409` and reports
  `expected_seq` / `received_seq`.
- A new epoch must start at sequence 0. Accepted producer appends return `200`
  over HTTP and echo `Producer-Epoch` and `Producer-Seq`.
- Closing a producer and starting a new epoch is supported.
- `AppendOptions.seq` maps to `Stream-Seq` for strict lexicographic ordering.
  A regression returns `409 seq_regression`.
- Producer headers must appear together. Partial headers return `400
  partial_producer_headers`.

## JSON mode

Set a JSON content type to enable JSON mode. A JSON array body is flattened
one level into messages, with boundaries preserved so reads can reconstruct the
array. Empty-array PUTs are supported. Invalid JSON returns `400 invalid_json`;
an appended empty array returns `400 empty_array`. The batch limit is 4096
messages. Binary content is automatically base64-encoded in SSE events.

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
  data up to the fork point and continues with the same offset space and
  independent producer state. Initial `body` and `closed` options append and
  close after the inherited prefix. The fork inherits the source TTL unless
  you set `ttl_seconds` or `expires_at_ms`. `Stream-Forked-From` accepts
  `/events/a` and `events/a`; empty, double-slash, query, and fragment values
  return `400 invalid_fork_source`. A repeated fork create with the same
  source and anchor is idempotent.
- **TTL**: set `ttl_seconds` or `expires_at_ms` on create. Setting both returns
  `400 ttl_conflict`. Expiry slides on reads and writes, not on `head`.
- **Close**: `Engine.close` or `AppendOptions { closed: true, .. }` marks the
  stream closed; later appends return `409` with `Stream-Closed: true`. Closing
  an already closed stream is idempotent.
- **Delete**: `Engine.delete` removes a stream with no forks. When active forks
  reference a source, the source becomes soft-deleted: direct reads, heads,
  appends, and deletes return `410 gone`, and `PUT` cannot recreate the path
  (`409 path_blocked`). Forks keep reading inherited data. Deleting the last
  fork cascades cleanup; after cleanup the path can be created again.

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

## Durable reader and writer

`DurableReader` and `DurableWriter` add stream I/O helpers on top of the
engine. `HttpDurableReader` and `HttpDurableWriter` provide the same record
batching, limits, epoch bump, and sequence-gap repair over the HTTP protocol
with `http.Call`. They are the local replacement for Golem actor stream
helpers.

```blood
provide { std.sys.MemFs } {
    let e: durable.stream.Engine = durable.stream.Engine.new_memory()
    let cfg: durable.stream.WriterConfig = durable.stream.WriterConfig {
        path: "actors/io".clone(),
        batch_size: 2u64,
        producer_id: "io-w".clone(),
        ..durable.stream.WriterConfig.new("actors/io".clone())
    }
    let w: durable.stream.DurableWriter = durable.stream.DurableWriter.new(cfg)
    let _ = durable.stream.DurableWriter.write(mut e, mut w, "{\"n\":1}".clone(), 0u64)?
    let second: Option<durable.stream.DurableWriteOutcome> = durable.stream.DurableWriter.write(
        mut e, mut w, "{\"n\":2}".clone(), 1u64)?
    let closed: durable.stream.DurableWriteOutcome = durable.stream.DurableWriter.close(
        mut e, mut w, 2u64)?
    let r: durable.stream.DurableReader = durable.stream.DurableReader.new(
        durable.stream.ReaderConfig.new("actors/io".clone()))
    let batch: durable.stream.DurableReadOutcome = durable.stream.DurableReader.read(
        mut e, mut r, 3u64)?
}
```

Writer behavior:

- `DurableWriter.write` buffers one JSON value. It flushes when the batch is
  full and returns `Some(DurableWriteOutcome)` after a flush, or `None` while
  buffering.
- `DurableWriter.flush` sends pending values as one JSON array batch.
  `DurableWriter.close` flushes and closes the stream.
- `WriterConfig` defaults: content type `application/json`, batch size 256,
  max retries 5, and a stable producer id derived from the path.
- Limits are 1 MiB per record or request body and 4096 messages per batch.
  Oversized values return `413 record_too_large`; oversized batches or bodies
  fail with `413`.
- On `409` with `expected_seq`, the writer repairs `next_seq` and retries. On
  `403` with a current `producer_epoch`, it bumps to `epoch + 1`, resets
  `next_seq` to 0, and retries. Transient `io_error` retries up to the budget.
  Exhaustion returns `503 retry_exhausted`.
- A closed writer returns `writer_closed`.

Reader behavior:

- `DurableReader.read` reads one catch-up batch of JSON entries, advances the
  offset, and marks `done` when the stream is closed and fully read.
- `ReaderConfig.max_records` caps entries per batch (default 1024, maximum
  1024). Larger JSON results are sliced and the offset advances by the slice.
- `DurableReader.read_all` reads until closure or `max_batches`; it stops on
  an empty non-closed batch. It returns `Vec<DurableReadOutcome>`.

The HTTP-backed variants take a base URL instead of an engine and need
`http.Call`:

```blood
provide { http.Client.Stub(http.ClientStubConfig.empty()), http.Call.Loopback, ... } {
    let w: durable.stream.HttpDurableWriter = durable.stream.HttpDurableWriter.new(
        "http://127.0.0.1:8080".clone(), durable.stream.WriterConfig.new("actors/io".clone()))
    let _ = durable.stream.HttpDurableWriter.write(mut w, "{\"n\":1}".clone())?
    let closed: durable.stream.DurableWriteOutcome = durable.stream.HttpDurableWriter.close(mut w)?
    let r: durable.stream.HttpDurableReader = durable.stream.HttpDurableReader.new(
        "http://127.0.0.1:8080".clone(), durable.stream.ReaderConfig.new("actors/io".clone()))
    let batch: durable.stream.DurableReadOutcome = durable.stream.HttpDurableReader.read(mut r)?
}
```

## HTTP server

Actor-scoped stream paths are accepted by both server layers: a request for
`/actors/{type}/{id}/streams/{path}` maps to stream path
`actors/{type}/{id}/{path}`. The standalone stream layers do not check that the
actor exists or authorize per actor. `durable.host.HostExchange` serves these
stream routes alongside actor and agent routes, checks actor existence and
bearer auth, and projects actor events into
`actors/{type}/{id}/events` and event-named streams; see the
[Host services guide](host-services.md).

There are two server layers plus a worker handler:

- `DurableStreamsApp` is an `http.App` layer. It handles the full protocol,
  including `__ds` subscription routes. Its SSE path sends the current batch
  plus control events and closes.
- `DurableStreamsExchange` is a streaming `http.Exchange` layer for live SSE.
  It needs `DurableStreamsShared`, which holds the engine, subscription state,
  and live SSE map across worker threads. Pair it with
  `http.serve_exchange` and a small `tick_ms` so open SSE connections are
  polled for new data and reconnect deadlines.
- `DurableStreamsWorker` offloads every Exchange route to an
  `http.WorkerPool` through `http.WorkerLane.FromPool(pool)`. This keeps a
  slow long-poll request from blocking the reactor or other requests.

A complete runnable server is in
[`examples/server/main.blood`](../../examples/server/main.blood):

```blood
pub fn main() needs { std.sys.Stdio, std.sys.Net, std.sys.Poll, std.sys.Clock, std.sys.Fs }
    fails { std.sys.IoError, http.RouteConflict, http.WorkerLimitExceeded } {
    let seed: [u8; 32] = [7u8; 32]
    std.sys.Stdio.eprintln("durable.stream server listening on http://127.0.0.1:8080")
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

Pass an empty root for an in-memory engine, or a directory to persist streams
and subscriptions. The `base_url` argument sets the host prefix for absolute
`Location` headers. The server exposes:

| Area | Endpoints |
| --- | --- |
| Streams | `PUT /{path}`, `POST /{path}`, `GET /{path}`, `HEAD /{path}`, `DELETE /{path}` |
| Preflight | `OPTIONS /{path}` returns `204` with CORS headers |
| Subscriptions | `PUT/GET/DELETE /__ds/subscriptions/{id}`, `POST /__ds/subscriptions/{id}/streams`, `DELETE /__ds/subscriptions/{id}/streams/{path}` |
| Subscription actions | `POST /__ds/subscriptions/{id}/claim`, `/ack`, `/callback`, `/release` |
| Keys | `GET /__ds/jwks.json` |

### HTTP status and headers

| Operation | Success and error behavior |
| --- | --- |
| `PUT` create or fork | `201` created with an absolute `Location` (base URL + stream path), `Stream-Next-Offset`, `Content-Type`, `Cache-Control: no-store`; `200` idempotent config match; `409` `config_mismatch`, `path_blocked`, or fork conflict; `400` bad headers or fork source; `413` oversized initial body |
| `POST` append or close | `204` plain append, close, or duplicate producer; `200` accepted producer append; `403` stale epoch with `Producer-Epoch`; `409` gap with `Producer-Expected-Seq` and `Producer-Received-Seq`, closed stream with `Stream-Closed: true`, or `seq_regression`; `400` `empty_array` or partial producer headers; `413` limit exceeded |
| `GET?offset=` catch-up | `200` with body, `Stream-Next-Offset`, `Stream-Up-To-Date`, `ETag`, `Cache-Control: public, max-age=60, stale-while-revalidate=300`, and `Stream-Closed` when closed; an `offset=now` read has no `ETag` and uses `Cache-Control: no-store`; `304` for exact `If-None-Match`; `400 invalid_offset`; `404`; `410 gone` |
| `GET?offset=&live=long-poll` | `200` with data and the same ETag/cache headers as catch-up; `204` timeout with `Stream-Cursor`, `Stream-Up-To-Date`, `Stream-Next-Offset`, and `Cache-Control: no-store`; `204` with `Stream-Closed: true` for a closed stream; `400 missing_offset` or `invalid_live` |
| `GET?offset=&live=sse` | `200 text/event-stream` with `Cache-Control: no-cache`, `data:<payload>` and `event: control\ndata:<json>` frames (no space after `data:`); `stream-sse-data-encoding: base64` for binary streams; closure control event |
| `HEAD` | `200` with `Content-Type`, `Stream-Next-Offset`, `Cache-Control: no-store`, optional `Stream-TTL`, `Stream-Expires-At`, `Stream-Closed`; `404`; `410` |
| `DELETE` | `204` with `Cache-Control: no-store`; later direct requests return `410 gone`; `PUT` returns `409 path_blocked` while forks keep a soft-deleted source alive |
| Subscriptions | `201` create or `200` re-confirm; `409` config mismatch; claim `200`, `409 ALREADY_CLAIMED` or `FENCED`; ack, callback, and release `200` or `409 FENCED`; JWKS `200` |

Error responses are JSON bodies with `{"error":{"code":"...","message":"..."}}`.
Stable codes include `not_found`, `gone`, `config_mismatch`, `path_blocked`,
`seq_regression`, `invalid_offset`, `invalid_live`, `invalid_body`,
`empty_array`, `partial_producer_headers`, `body_too_large`,
`batch_too_large`, and `invalid_fork_source`.

Headers include `Stream-Next-Offset`, `Stream-Cursor`, `Stream-Up-To-Date`,
`Stream-Closed`, `Stream-TTL`, `Stream-Expires-At`, `Stream-Seq`, `ETag`,
`Location`, and `Cache-Control`. Create, append, head, delete, error, and
ETag-less reads use `Cache-Control: no-store`; subscription responses use it
too. Catch-up and
long-poll reads with an ETag use `Cache-Control: public, max-age=60,
stale-while-revalidate=300`. SSE uses `Cache-Control: no-cache`. Producer
responses echo `Producer-Epoch` and `Producer-Seq`, or conflict fields
`Producer-Expected-Seq` and `Producer-Received-Seq`. Binary SSE responses send
`stream-sse-data-encoding: base64`.

Every buffered and Exchange response, including errors and `OPTIONS`, carries
the browser security and CORS headers: `Access-Control-Allow-Origin: *`,
`Access-Control-Allow-Methods`, `Access-Control-Allow-Headers`,
`Access-Control-Expose-Headers`, `X-Content-Type-Options: nosniff`, and
`Cross-Origin-Resource-Policy: cross-origin`. Live SSE response heads send
`Access-Control-Allow-Origin: *`, `X-Content-Type-Options: nosniff`, and
`Cross-Origin-Resource-Policy: cross-origin`. JWKS uses `Cache-Control:
public, max-age=300`.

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
`Client.sse` returns `(ReadOutcome, raw SSE body, base64 flag)`. It checks the
`stream-sse-data-encoding` header and applies control events to the outcome.

For socket-free tests, provide `http.Call.Loopback` together with
`DurableStreamsApp` and a stub client config. See
[`durable/stream/server_tests.blood`](../../durable/stream/server_tests.blood).

## Subscriptions and webhooks

Subscriptions are configured as JSON and stored under `__ds`. A subscription
must include a `pattern`, explicit `streams`, or both. `*` matches one path
segment and `**` matches zero or more segments. `lease_ttl_ms` must be between
1000 and 600000 ms (default 30000). There are two types:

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

Pass the token to `Client.ack`, `Client.callback`, or `Client.release`; the
client sends it as `Authorization: Bearer <token>`. A stale token or
generation is rejected with `409 FENCED`; a second worker claiming an active
wake gets `409 ALREADY_CLAIMED`. Lease expiry and release are handled by the
subscription engine. Acks are last-processed inclusive.

Webhook subscriptions use a config such as
`{"type":"webhook","pattern":"events/*","webhook":{"url":"https://hooks.example.com/hook"},"lease_ttl_ms":5000}`.
Webhook signatures use Ed25519. Receivers verify `Webhook-Signature` with keys
from `GET /__ds/jwks.json`. Webhook retries back off from 1 s to 60 s with
jitter. Invalid webhook URLs are rejected. Stream-level authorization remains
the embedding server's job; subscription claim, ack, callback, and release
check bearer tokens.

## SSE

Live SSE follows protocol §5.8:

- Connect at the tail (`offset=now`) or a specific offset.
- The server sends an initial `control` event, then `data` + `control` on
  appends, and a closure control event when the stream closes. Frames use
  `data:<payload>` with no space after the colon.
- Connections have a reconnect deadline (default 60 s, configurable with
  `timeout` seconds or `timeout_ms`); clients reconnect from the last
  `streamNextOffset`.
- Forked streams deliver inherited data first, then fork data. Source appends
  after the fork point are not delivered.
- Binary content is base64-encoded automatically and advertised with
  `stream-sse-data-encoding: base64`.

Try the example server with:

```sh
curl -N 'http://127.0.0.1:8080/demo?offset=now&live=sse'
```

## WebSocket bridge

`durable.stream.ws_serve(port)` starts a WebSocket bridge on
`127.0.0.1:<port>` beside the HTTP exchange. It upgrades `GET /ws/{stream-path}`
and runs each connection in its own task over the shared
`DurableStreamsShared` state. Text and binary frames append their bytes to the
stream at `{stream-path}` (creating it as `application/octet-stream` when
missing). New stream bytes return to the client as binary WebSocket frames,
starting at offset `0`. Ping frames get a pong; close frames end the session;
fragmented messages are reassembled up to `max_frame_bytes`.

- Path helpers: `ws_request_stream_path(request_target)` extracts the stream
  path from `/ws/{stream-path}` and rejects `/ws/` or other prefixes;
  `ws_stream_url(host_port, stream_path)` builds `ws://<host_port>/ws/<path>`.
- Framing: unmasked client frames, invalid UTF-8 text, oversized frames,
  unknown opcodes, and continuation misuse close with a protocol close code.
- Config: `WsStreamConfig.default()` uses a 20 ms poll interval, 1 MiB frame
  limit, and 8 KiB handshake limit.
- Client: use `http.WsConn` (`connect`, `send_text`, `next_event`, `close`) or
  your own WebSocket client. The bridge requires `DurableStreamsShared` and
  `std.tasks.Tasks` (for example `PoolTasks`).
- Example: `examples/golem/golem.yaml` sets `ws_port: 8082`; connect to
  `ws://127.0.0.1:8082/ws/chat` to append to and read stream `chat`.

The bridge has no TLS, auth, or per-stream authorization; terminate TLS in
front and use the HTTP stream routes for authenticated access.

## Limits and notes

- The engine is deterministic: time is passed in as `now_ms`; no wall clock
  or randomness inside the engine.
- Long-poll reads wait in 5 ms `Clock.sleep` steps until data arrives or the
  timeout elapses.
- `DurableStreamsExchange` keeps connections open and polls on the
  `serve_exchange` tick. Pair it with `DurableStreamsWorker` and a
  `http.WorkerPool` so long-poll and other routes run off the reactor.
  `DurableStreamsApp` SSE sends the current batch plus control events and
  closes.
- Webhook delivery runs synchronously while the server state lock is held; a
  webhook target that calls back into the same server can deadlock. Deliver to
  a separate worker or server when callbacks re-enter the server.
- Subscription tokens and JWKS are implemented; stream-level authorization and
  TLS are not built in. Terminate TLS in front of the server or wrap the `http`
  layer.
- The WebSocket bridge (`ws_serve`) is a separate listener with `/ws/{stream-path}`
  mapping. The package provides no CLI, durable proxy, state protocol,
  StreamDB, or StreamFS. It also has no CDN deployment logic.
- Catch-up and long-poll read responses with an ETag set `Cache-Control:
  public, max-age=60, stale-while-revalidate=300`. Reads from `offset=now` have
  no ETag and use `Cache-Control: no-store`. Add `private` at a proxy for
  user-specific or confidential streams; the protocol recommends `private`
  for shared user data.

## Testing

```sh
blood test durable.stream
```

The suite covers engine behavior, loopback HTTP server/client and exchange
behavior, durable reader/writer round trips, WebSocket path mapping and a
loopback WebSocket frame round trip, `pkg/verify` models (`StreamSpec`,
`SubSpec`), mutation gates, and property tests. See
[`durable/stream/README.md`](../../durable/stream/README.md) for the full
breakdown and [`verification/README.md`](../../verification/README.md) for the
live HTTP script with 114 assertions.

Live comparison on 2026-12-28 ran the official
`@durable-streams/server-conformance-tests@0.3.7` suite against the Blood
server and the upstream `@durable-streams/server@0.3.9` reference server.
Both results were 332 passed and 6 skipped, exit 0. The 6 skipped tests are
the opt-in reserved subscription API checks, which the run did not enable;
the local `__ds` tests cover subscriptions. See
[`verification/README.md`](../../verification/README.md#live-comparison) for
commands and timeouts.
