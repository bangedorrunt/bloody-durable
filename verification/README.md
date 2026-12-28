# Verification

External checks that complement the package `pkg/verify` suites: Stately
model checks, an XState trace conformance check, live HTTP and host checks,
and live upstream comparison runs.

## Model checks

The Stately native checker lives in the agent skill installation. Set
`STATELY_CHECK` to use another path. Run both models and the trace check:

```sh
sh verification/check.sh
```

The script writes reports and graphs under `verification/runs/` (ignored by
git) and fails if any rule breaks or is not checked.

### Actors

`actors/model.json` and `actors/rules.json` model idle, waiting, and blocked
actor phases with a bounded counter, two queue slots, a read-only cache, and
the value captured on read-only violation. Checked rules:

- blocked actors keep the state from the blocking call;
- a blocked actor has an empty queue;
- a live cache value matches the actor state;
- queue slots stay contiguous;
- state and queue values stay in bounds;
- blocked and two-queued-call states are reachable;
- no dead ends.

Citations point to `durable/actors/runtime.blood`.

### XState

`xstate/model.json` and `xstate/rules.json` model the breaker machine used in
`xstate/verify_tests.blood`: closed, open, and half-open states with failures
bounded at two. Checked rules:

- open and half-open states require at least two failures;
- closed states never exceed two failures;
- half-open is reachable;
- no dead ends.

`xstate/trace.jsonl` records a seven-step recovery trace produced by the
Blood `Machine.step` engine: two failures, trip, cooldown, failed probe,
cooldown, and successful probe. `stately-check conform` checks the trace
against the model.

## Live HTTP check

Build the server and run it on a fresh in-memory state:

```sh
blood build examples_server.main -o /tmp/bloody_server_test
/tmp/bloody_server_test &
BASE=http://127.0.0.1:8080 bash verification/live-http.sh
```

`live-http.sh` makes 114 HTTP assertions with `curl` against the real socket
server. It covers stream create and idempotency, config mismatch, appends,
offset reads, ETag/304, head, empty catch-up, JSON batches and empty-array
rejection, producer dedupe/gap/epoch fencing and partial headers, `Stream-Seq`,
fork inheritance and append, soft delete, close and post-close conflicts, the
1 MiB request limit (`413`), error responses, long-poll timeout, binary reads
and base64 SSE, live SSE data/control/closure events, subscriptions and wake
events, claim/token ack, stale ack fencing, and JWKS.

The server keeps streams in memory and the script uses fixed paths. Restart
the server before each run:

```sh
kill %1
/tmp/bloody_server_test &
BASE=http://127.0.0.1:8080 bash verification/live-http.sh
```

## Live host check

Build the host example and run it on a fresh in-memory state:

```sh
blood build examples_host.main -o /tmp/bloody_host_test
/tmp/bloody_host_test &
BASE=http://127.0.0.1:8081 bash verification/live-host.sh
```

`live-host.sh` makes 44 HTTP assertions with `curl` against the real host
socket server. It covers actor calls, views, history, idempotency keys,
missing actors, promise creation and webhook URLs, webhook completion and
actor resume, unknown webhooks, actor-scoped stream create/append/read plus
the underlying path, bad agent turns, and missing agents. Agent model calls
need an OpenAI-compatible endpoint at the URL in `examples/host/main.blood`
(`http://127.0.0.1:11434/v1/chat/completions`); the loopback tests cover the
journaled agent path with a stub client.

## Live config-driven server check

Build and run the Golem-like server from its sample `golem.yaml`:

```sh
blood build examples_golem.main -o /tmp/bloody_golem_test
/tmp/bloody_golem_test plan examples/golem/golem.yaml
/tmp/bloody_golem_test deploy examples/golem/golem.yaml --dry-run
/tmp/bloody_golem_test serve examples/golem/golem.yaml &
curl -X POST http://127.0.0.1:8081/actors/Counter/demo/call/add -d 3
curl http://127.0.0.1:8081/actors/Counter/demo
```

The sample config uses `127.0.0.1:8081` for HTTP and `127.0.0.1:8082` for the
WebSocket bridge. Connect to `ws://127.0.0.1:8082/ws/chat` to append bytes to
stream `chat`; new stream bytes return as binary frames. `deploy` writes a
manifest under the directory that holds the config.

## Live comparison

These runs compare the repository with the official upstream tools. Results
below were observed on 2026-12-28.

### Durable Streams conformance

Start the Blood server on a fresh in-memory state:

```sh
blood build examples_server.main -o /tmp/bloody_server_test
/tmp/bloody_server_test &
```

Install the official conformance suite and Vitest in a scratch directory, copy
[`durable-streams-conformance.test.ts`](durable-streams-conformance.test.ts),
and run it with a timeout above the server's long-poll timeout:

```sh
mkdir -p /tmp/ds-conformance
cd /tmp/ds-conformance
npm init -y
npm install @durable-streams/server-conformance-tests@0.3.7 vitest@4.1.12
cp /path/to/bloody-durable/verification/durable-streams-conformance.test.ts .
CONFORMANCE_URL=http://127.0.0.1:8080 LONG_POLL_TIMEOUT_MS=25000 \
  npx vitest run --testTimeout=35000
```

Observed result: `332 passed | 6 skipped (338)`, exit 0, 70.98 s. The 6 skipped
tests are the opt-in reserved subscription API checks; the config does not set
`subscriptions: true`.

For the upstream reference comparison, install and start
`@durable-streams/server@0.3.9` on port 4437 with the default 30 s long-poll
timeout, then run the same suite with:

```sh
CONFORMANCE_URL=http://127.0.0.1:4437 LONG_POLL_TIMEOUT_MS=30000 \
  npx vitest run --testTimeout=35000
```

Observed result: `332 passed | 6 skipped (338)`, exit 0, 80.76 s.

### XState live differential

Install `xstate@6.0.0-beta.15` in `/tmp/xstate-live`, copy the harness there so
Node resolves the package, and run it from the repository root:

```sh
mkdir -p /tmp/xstate-live
(cd /tmp/xstate-live && npm init -y && npm install xstate@6.0.0-beta.15)
cp verification/xstate_live_diff.mjs /tmp/xstate-live/
node /tmp/xstate-live/xstate_live_diff.mjs xstate/conformance_tests.blood
```

Observed result: `LIVE XSTATE RESULT: total=176 pass=176 fail=0`, exit 0. The
harness converts Blood JSON expressions to a `@code` evaluator, maps state
`onDone` to `xstate.done.state.<id>`, records exec names, and patches
`machine.options` because beta.15 `machineFromJSON` rejects
`options.maxIterations`.
