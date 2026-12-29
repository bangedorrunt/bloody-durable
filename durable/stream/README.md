# durable.stream

A pure-Blood implementation of the Durable Streams protocol: a deterministic,
file-backed stream engine, the HTTP wire protocol, `http.App` and
`http.Exchange` server layers, a typed HTTP client, and the `__ds`
subscription/wakeup control plane.

No Rust, C, or FFI. Built on Blood 0.0.25 and the first-party `http` package.

Full guide: [`docs/guides/durable-streams.md`](../../docs/guides/durable-streams.md).
Upstream guide: [Golem mapping](../../docs/guides/golem-mapping.md).
Parity overview: [upstream docs parity](../../docs/guides/upstream-parity.md).
Agent skill: [`skills/durable-stream/SKILL.md`](../../skills/durable-stream/SKILL.md).

## What it does

- **Streams**: create (idempotent, config-checked), append, close, delete
  (soft delete with cascade GC), head, catch-up reads, long-poll reads, SSE.
- **Offsets**: 20-digit zero-padded, lexicographically sortable offsets;
  `-1` (begin) and `now` sentinels; opaque cursor tokens that advance past a
  client cursor.
- **Producers**: idempotent producer dedupe, epoch fencing, sequence gap
  detection, producer close, and `Stream-Seq` strict ordering.
- **JSON mode**: one-level flattening of JSON arrays into messages, boundary
  preservation, empty-array PUT, and JSON-array read encoding.
- **Forks**: copy-on-fork at a byte or message offset, sub-offset refinement,
  inherited data with continued offsets, and independent producer state.
- **TTL**: sliding expiry on reads/writes (not head), absolute `expires_at`.
- **SSE**: live streaming per protocol §5.8 — connect at the tail or an
  offset, initial `control` event, `data` + `control` on appends, closure
  event, ~60 s reconnect deadline, inherited-then-fork data on forked streams,
  and automatic base64 for binary content.
- **WebSocket bridge**: `ws_serve(port)` upgrades `/ws/{stream-path}`, appends
  text/binary frames to the stream, and returns stream bytes as binary frames;
  path helpers `ws_stream_url` and `ws_request_stream_path`; client uses
  `http.WsConn`.
- **Subscriptions (`__ds`)**: glob-matched stream sets, pull-wake claim/ack/
  release with generation fencing and lease expiry, webhook delivery with
  Ed25519-signed callbacks, auto-ack, retry with backoff, and JWKS.
- **Limits and batching**: 1 MiB record/body limit and 4096 JSON message
  batch limit; `DurableWriter` and `HttpDurableWriter` batch entries, repair
  producer sequence gaps, bump stale epochs and retry transient I/O;
  `DurableReader` and `HttpDurableReader` page JSON entries and track closure.
  The `Http` variants run over the protocol with `http.Call`.
- **Storage**: in-memory or file-backed (`<root>/streams/<id>/...`), atomic
  metadata writes, append-only record log, copy-on-fork, reopen recovery.

## Layout

| File | Role |
| --- | --- |
| `types.blood` | Options, outcomes, metadata, records, errors, content modes |
| `offsets.blood` | Offset format/parse/compare, sentinels, arithmetic |
| `json_mode.blood` | JSON validation, flattening, array encoding |
| `store.blood` | In-memory and file-backed stream store |
| `engine.blood` | Protocol engine: create/fork/append/close/read/delete/SSE |
| `subscriptions.blood` | Subscription config, glob matching, claim/ack/release, webhooks, JWKS |
| `protocol.blood` | HTTP request parsing and response encoding |
| `server.blood` | `DurableStreamsShared` state, `DurableStreamsApp` `http.App` layer, `DurableStreamsExchange` live-SSE `http.Exchange` layer, `DurableStreamsWorker`, `__ds` routes, and actor-scoped `/actors/{type}/{id}/streams/...` path mapping |
| `ws.blood` | `WsStreamConfig`, `ws_stream_url`, `ws_request_stream_path`, `ws_serve`, WebSocket handshake/frame loop over shared stream state |
| `client.blood` | Typed HTTP client over `http.Call` |
| `durable_io.blood` | `DurableReader` / `DurableWriter` and `HttpDurableReader` / `HttpDurableWriter` with limits, batching and retries |
| `engine_tests.blood` | Engine behavior tests (24) |
| `durable_io_tests.blood` | Reader/writer, HTTP reader/writer, sequence repair, epoch bump and limit tests (5) |
| `server_tests.blood` | Loopback HTTP server/client, exchange, and actor-scoped path tests (10) |
| `verify_tests.blood` | `pkg/verify` models, mutation gates, property tests (11) |
| `regression_tests.blood` | Protocol, server, auth, retry, and fork regressions (14) |
| `ws_tests.blood` | Path mapping and loopback WebSocket frame round trip (2) |

## Quick start

### In-memory engine

```blood
let e: durable.stream.Engine = durable.stream.Engine.new_memory()
let _ = durable.stream.Engine.create(mut e, "events/a".clone(),
    durable.stream.CreateOptions { content_type: .Some("text/plain".clone()), ..durable.stream.CreateOptions.empty() }, 1000u64)?
let _ = durable.stream.Engine.append(mut e, "events/a".clone(), std.bytes.of_str("hello".clone()),
    durable.stream.AppendOptions { content_type: .Some("text/plain".clone()), ..durable.stream.AppendOptions.empty() }, 1001u64)?
let r: durable.stream.ReadOutcome = durable.stream.Engine.read(mut e, "events/a".clone(),
    durable.stream.ReadOptions.catch_up(.None), 1002u64)?
```

### HTTP server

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

`DurableStreamsShared.New(root, seed, base_url)` holds the engine,
subscription state, and live SSE map. `DurableStreamsExchange` needs that
layer and serves live SSE (`GET ?live=sse`) as a streaming `http.Exchange`
pull response; `serve_exchange` with a small `tick_ms` polls open SSE
connections for new data and reconnect deadlines. `DurableStreamsWorker`
offloads every Exchange route to the `http.WorkerPool` through
`http.WorkerLane.FromPool(pool)`, so long-poll requests do not block the
reactor. `DurableStreamsApp` is the buffered `http.App` alternative (SSE sends
the current batch plus control and closes). An empty `root` selects an
in-memory engine; pass a directory to persist streams and subscriptions. The
`base_url` argument sets the host prefix for absolute `Location` headers. A
complete runnable server is in
[`examples/server/main.blood`](../../examples/server/main.blood).

### HTTP client

```blood
let c: durable.stream.Client = durable.stream.Client.new("http://127.0.0.1:8080".clone())
let _ = durable.stream.Client.create(c, "events/a".clone(), durable.stream.CreateOptions { content_type: .Some("text/plain".clone()), ..durable.stream.CreateOptions.empty() })?
let _ = durable.stream.Client.append(c, "events/a".clone(), std.bytes.of_str("hello".clone()), durable.stream.AppendOptions { content_type: .Some("text/plain".clone()), ..durable.stream.AppendOptions.empty() })?
let r: durable.stream.ReadOutcome = durable.stream.Client.read(c, "events/a".clone(), durable.stream.ReadOptions.catch_up(.None))?
```

Client methods need `http.Call`; in tests or examples provide
`http.Call.Loopback` together with `DurableStreamsApp` to run without sockets.

### WebSocket bridge

```blood
let base_url: str = durable.stream.ws_stream_url("127.0.0.1:8082", "chat")
// Inside a provide block with DurableStreamsShared and std.tasks.Tasks:
// let _ = fork { let _ = durable.stream.ws_serve(8082u16) }
```

`ws_serve(port)` upgrades `GET /ws/{stream-path}`, appends text and binary
frames to the stream, and sends new stream bytes back as binary frames. Paths
are validated by `ws_request_stream_path`. `WsStreamConfig` sets the poll
interval, frame limit, and handshake limit. The bridge needs
`DurableStreamsShared` and `std.tasks.Tasks`; it has no TLS or auth.

## Protocol surface

| Area | Endpoints / behavior |
| --- | --- |
| Streams | `PUT /{path}` (create, fork, idempotent), `POST /{path}` (append, close, `Stream-Seq`, producer headers), `GET /{path}` (catch-up, long-poll, SSE), `HEAD /{path}`, `DELETE /{path}` |
| Subscriptions | `PUT/GET/DELETE /__ds/subscriptions/{id}`, `POST /__ds/subscriptions/{id}/streams`, `DELETE /__ds/subscriptions/{id}/streams/{path}`, `POST /__ds/subscriptions/{id}/claim`, `POST /__ds/subscriptions/{id}/ack`, `POST /__ds/subscriptions/{id}/callback`, `POST /__ds/subscriptions/{id}/release`, `GET /__ds/jwks.json` |
| Headers | `Stream-Next-Offset`, `Stream-Cursor`, `Stream-Up-To-Date`, `Stream-Closed`, `ETag`, absolute `Location`, `Cache-Control` (`no-store`, `no-cache` for SSE, or `public, max-age=60, stale-while-revalidate=300` for reads with an ETag), producer headers, `Stream-Seq`, CORS and browser security headers |
| Preflight | `OPTIONS /{path}` returns `204` with CORS headers |
| Errors | JSON error bodies with stable codes (`not_found`, `gone`, `config_mismatch`, `seq_regression`, `invalid_offset`, `invalid_body`, `empty_array`, ...) plus status/headers for producer conflicts (403 stale epoch, 409 sequence gap) and closed streams (409 `Stream-Closed`) |

## Verification

`blood test durable.stream` runs 66 tests. The official
`@durable-streams/server-conformance-tests@0.3.7` suite passed 332 tests with
6 skipped against this server and against the upstream
`@durable-streams/server@0.3.9` reference server (both exit 0; the 6 skipped
are opt-in subscription API checks):

- **Engine tests (24)**: create idempotence/config mismatch, append/read,
  close, atomic append+close, JSON flattening and empty arrays, producer
  dedupe/fencing/gaps, producer close and new epoch, `Stream-Seq`, fork
  inheritance and sub-offset refinement, JSON fork message offsets, soft
  delete and cascade GC, TTL sliding/absolute expiry, file-backed reopen,
  SSE data/control/closure, binary base64 SSE, cursor advance, opaque offsets,
  and live SSE: connect at tail, append from another task and receive
  data+control, closure, reconnect deadline and resume from offset, forked
  stream inherited-then-fork delivery, and binary base64.
- **Reader/writer tests (5)**: batching, flush-on-close, reader paging,
  producer sequence gap repair, stale epoch bump, oversized body, batch and
  record rejection, and HTTP-backed writer/reader round-trip over a loopback
  server.
- **Server tests (10)**: loopback create/append/read/head/close/delete, JSON
  mode and producers, fork and soft delete, SSE and long-poll timeout,
  pull-wake subscription claim/ack/release/fencing, signed webhook delivery
  with auto-ack, exchange live SSE data/control/closure/timeout, exchange
  base64 advertisement, default SSE/long-poll timeouts (60 s / 25 s), and
  actor-scoped stream path mapping.
- **Verify tests (11)**: two `pkg/verify` models with conformance SUTs over
  the real `Engine` and `SubscriptionEngine`:
  - `StreamSpec` (create/append/close/delete/fork/producer protocol):
    exhaustive safety + conformance, plus 6 planted bugs caught by
    `verify.breaks` (`allow_append_closed`, `skip_producer_dedup`,
    `skip_epoch_fence`, `skip_delete_gone`, `fork_starts_closed`,
    `fork_beyond_tail`).
  - `SubSpec` (subscription claim/ack/release/fencing/lease protocol):
    exhaustive safety + conformance, plus 4 planted bugs caught by
    `verify.breaks` (`skip_fence`, `skip_pending_wake`,
    `skip_generation_increment`, `skip_lease_expiry`).
  - Property tests: offset round-trip/sortability, JSON flattening
    boundaries, glob matching, cursor monotonicity, RFC3339 round-trip,
    webhook signature tamper rejection, and durable writer/reader round-trip
    across batch boundaries.
- **WebSocket tests (2)**: URL and request path mapping, and a loopback
  `http.WsConn` text send that receives the appended bytes as a binary frame.
- **Regression tests (14)**: `header_true` ignores non-true values and 304
  carries `Stream-Cursor`, timeout saturation and empty-worker rejection,
  `read_has_data` on empty JSON arrays, truncated-log recovery and uncommitted
  record drop, file-backed JSON batch append, webhook URL validation, bearer
  auth for ack/callback/release, webhook `done: false` lease expiry
  redelivery, webhook failure retry maintenance, client duplicate/claim
  escaping, fork idempotency with omitted offset/inherited TTL, live-read
  offset requirement, and a property test for escaped claim workers.

## Benchmarks

`blood bench -k bench_` from the repository root (benchmarks live in the
[`benchmarks`](../../benchmarks) package; Blood 0.0.25, `-O3`, Apple arm64; median
ns/iter):

| Benchmark | ns/iter | p95 ns/iter | Peak RSS |
| --- | ---: | ---: | ---: |
| `bench_offset_format_parse` | 74.49 | 76.19 | 2.0 MiB |
| `bench_glob_match` | 98.12 | 103.56 | 2.0 MiB |
| `bench_subscription_hash` | 193.18 | 196.03 | 2.1 MiB |
| `bench_json_flatten` | 334.66 | 345.33 | 2.2 MiB |
| `bench_engine_sse_body` | 697.56 | 733.90 | 2.5 MiB |
| `bench_engine_append_read` | 1375.76 | 1577.47 | 2.5 MiB |
| `bench_engine_json_append` | 1871.05 | 1913.19 | 2.6 MiB |

## Using it from another package

From a checkout or workspace:

```blood
Dep { name: "durable.stream", source: .Path { path: "../bloody-durable/durable/stream" }, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
```

From Git (pin `rev` to a commit SHA or use `branch`/`tag`):

```blood
Dep {
    name: "durable.stream"
    source: .Git { url: "https://github.com/bangedorrunt/bloody-durable.git", rev: "0830e61915fb7c924122bb50d7811b9c94b4c958", path: "durable/stream" }
    caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]
}
```

The package depends on `http` from Blood's own packages; add the workspace
grants shown in the root README when you consume it from a workspace.

## Limits and notes

- The engine is deterministic: time is passed in as `now_ms`; no wall clock
  or randomness inside the engine.
- Long-poll reads wait in 5 ms `Clock.sleep` steps until data arrives or the
  timeout elapses (default 25 s). Use `DurableStreamsWorker` with a
  `http.WorkerPool` so long-poll requests run off the reactor.
- Live SSE (`DurableStreamsExchange`) keeps the connection open, polls on the
  `serve_exchange` tick, and closes at the reconnect deadline (default 60 s,
  configurable with `timeout` seconds or `timeout_ms`); clients reconnect from
  the last `streamNextOffset`. SSE frames use `data:<payload>` with no space,
  and responses use `Cache-Control: no-cache`. The buffered
  `DurableStreamsApp` SSE path sends the current batch plus control events and
  closes.
- Fork create applies initial `body` and `closed` after the inherited prefix
  and inherits source TTL unless overridden. Legacy zero offset
  `0000000000000000_0000000000000000` is accepted and treated as position 0.
- Read responses with an ETag use `Cache-Control: public, max-age=60,
  stale-while-revalidate=300`; `offset=now` reads have no ETag and use
  `Cache-Control: no-store`. Create, append, head, delete, errors, and
  timeout replies use `no-store`. Every response also carries CORS headers,
  `X-Content-Type-Options: nosniff`, and
  `Cross-Origin-Resource-Policy: cross-origin`.
- Webhook delivery uses the provided `http.Client`; retries back off from 1 s
  to 60 s with jitter and continue until delivery succeeds or the subscription is deleted.
- Webhook delivery runs synchronously while the server state lock is held; a
  webhook target that calls back into the same server can deadlock. Deliver to
  a separate worker/server or out of band when callbacks re-enter the server.
- Subscription tokens and JWKS are implemented; stream-level authorization is
  left to the embedding server (the `http.App` layer or `HostExchange` is the
  seam).
- Actor-scoped paths map `/actors/{type}/{id}/streams/{path}` to
  `actors/{type}/{id}/{path}`. The standalone stream server does not check that
  the actor exists or authorize per actor. `HostExchange` adds an actor
  existence check, optional bearer auth, and event projection.
- `durable.host.HostExchange` shares the exchange with host routes and the
  worker body plan; streams still use the `durable.stream` export functions.
- TLS is not built in; terminate TLS in front of the server or wrap the
  `http` layer.
