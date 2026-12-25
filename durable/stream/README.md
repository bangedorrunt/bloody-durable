# durable.stream

A pure-Blood implementation of the Durable Streams protocol: a deterministic,
file-backed stream engine, the HTTP wire protocol, an `http.App` server layer,
a typed HTTP client, and the `__ds` subscription/wakeup control plane.

No Rust, C, or FFI. Built on Blood 0.0.21 and the first-party `http` package.

Full guide: [`docs/guides/durable-streams.md`](../docs/guides/durable-streams.md).
Agent skill: [`skills/durable-stream/SKILL.md`](../skills/durable-stream/SKILL.md).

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
- **Subscriptions (`__ds`)**: glob-matched stream sets, pull-wake claim/ack/
  release with generation fencing and lease expiry, webhook delivery with
  Ed25519-signed callbacks, auto-ack, retry with backoff, and JWKS.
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
| `server.blood` | `DurableStreamsApp` `http.App` layer, `DurableStreamsExchange` live-SSE `http.Exchange` layer, and `__ds` routes |
| `client.blood` | Typed HTTP client over `http.Call` |
| `engine_tests.blood` | Engine behavior tests (24) |
| `server_tests.blood` | Loopback HTTP server/client and exchange tests (9) |
| `verify_tests.blood` | `pkg/verify` models, mutation gates, property tests (10) |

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

`DurableStreamsExchange` serves live SSE (`GET ?live=sse`) as a streaming
`http.Exchange` pull response; `serve_exchange` with a small `tick_ms` polls
open SSE connections for new data and reconnect deadlines. `DurableStreamsApp`
is the buffered `http.App` alternative (SSE sends the current batch plus
control and closes). `root` empty selects an in-memory engine; pass a
directory to persist streams and subscriptions. A complete runnable server is
in [`examples/server/main.blood`](../examples/server/main.blood).

### HTTP client

```blood
let c: durable.stream.Client = durable.stream.Client.new("http://127.0.0.1:8080".clone())
let _ = durable.stream.Client.create(c, "events/a".clone(), durable.stream.CreateOptions { content_type: .Some("text/plain".clone()), ..durable.stream.CreateOptions.empty() })?
let _ = durable.stream.Client.append(c, "events/a".clone(), std.bytes.of_str("hello".clone()), durable.stream.AppendOptions { content_type: .Some("text/plain".clone()), ..durable.stream.AppendOptions.empty() })?
let r: durable.stream.ReadOutcome = durable.stream.Client.read(c, "events/a".clone(), durable.stream.ReadOptions.catch_up(.None))?
```

Client methods need `http.Call`; in tests or examples provide
`http.Call.Loopback` together with `DurableStreamsApp` to run without sockets.

## Protocol surface

| Area | Endpoints / behavior |
| --- | --- |
| Streams | `PUT /{path}` (create, fork, idempotent), `POST /{path}` (append, close, `Stream-Seq`, producer headers), `GET /{path}` (catch-up, long-poll, SSE), `HEAD /{path}`, `DELETE /{path}` |
| Subscriptions | `PUT/GET/DELETE /__ds/subscriptions/{id}`, `POST /__ds/subscriptions/{id}/streams`, `DELETE /__ds/subscriptions/{id}/streams/{path}`, `POST /__ds/subscriptions/{id}/claim`, `POST /__ds/subscriptions/{id}/ack`, `POST /__ds/subscriptions/{id}/callback`, `POST /__ds/subscriptions/{id}/release`, `GET /__ds/jwks.json` |
| Headers | `Stream-Next-Offset`, `Stream-Cursor`, `Stream-Up-To-Date`, `Stream-Closed`, `ETag`, `Location`, `Cache-Control: no-store`, producer headers, `Stream-Seq` |
| Errors | JSON error bodies with stable codes (`not_found`, `gone`, `config_mismatch`, `closed`, `producer_gap`, `stale_epoch`, `invalid_offset`, `invalid_body`, ...) and HTTP statuses |

## Verification

`blood test durable.stream` runs 56 tests:

- **Engine tests (24)**: create idempotence/config mismatch, append/read,
  close, atomic append+close, JSON flattening and empty arrays, producer
  dedupe/fencing/gaps, producer close and new epoch, `Stream-Seq`, fork
  inheritance and sub-offset refinement, JSON fork message offsets, soft
  delete and cascade GC, TTL sliding/absolute expiry, file-backed reopen,
  SSE data/control/closure, binary base64 SSE, cursor advance, opaque offsets,
  and live SSE: connect at tail, append from another task and receive
  data+control, closure, reconnect deadline and resume from offset, forked
  stream inherited-then-fork delivery, and binary base64.
- **Server tests (9)**: loopback create/append/read/head/close/delete, JSON
  mode and producers, fork and soft delete, SSE and long-poll timeout,
  pull-wake subscription claim/ack/release/fencing, signed webhook delivery
  with auto-ack, exchange live SSE data/control/closure/timeout, exchange
  base64 advertisement, and default SSE/long-poll timeouts (60 s / 25 s).
- **Verify tests (10)**: two `pkg/verify` models with conformance SUTs over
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
    webhook signature tamper rejection.
- **Regression tests (13)**: `header_true` ignores non-true values and 304
  carries `Stream-Cursor`, timeout saturation and empty-worker rejection,
  `read_has_data` on empty JSON arrays, truncated-log recovery and uncommitted
  record drop, file-backed JSON batch append, webhook URL validation, bearer
  auth for ack/callback/release, webhook `done: false` lease expiry
  redelivery, webhook failure retry maintenance, client duplicate/claim
  escaping, fork idempotency with omitted offset/inherited TTL, live-read
  offset requirement, and a property test for escaped claim workers.

## Benchmarks

`blood bench -k bench_` from the repository root (benchmarks live in the
[`benchmarks`](../benchmarks) package; Blood 0.0.21, `-O3`, Apple arm64; median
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
  timeout elapses (default 25 s).
- Live SSE (`DurableStreamsExchange`) keeps the connection open, polls on the
  `serve_exchange` tick, and closes at the reconnect deadline (default 60 s,
  configurable with `timeout` seconds or `timeout_ms`); clients reconnect from
  the last `streamNextOffset`. The buffered `DurableStreamsApp` SSE path sends
  the current batch plus control events and closes.
- Webhook delivery uses the provided `http.Client`; retries back off from 1 s
  to 60 s with jitter and continue until delivery succeeds or the subscription is deleted.
- Webhook delivery runs synchronously while the server state lock is held; a
  webhook target that calls back into the same server can deadlock. Deliver to
  a separate worker/server or out of band when callbacks re-enter the server.
- Subscription tokens and JWKS are implemented; stream-level authorization is
  left to the embedding server (the `http.App` layer is the seam).
- TLS is not built in; terminate TLS in front of the server or wrap the
  `http` layer.
