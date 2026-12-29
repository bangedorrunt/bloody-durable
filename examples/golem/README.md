# examples/golem

A config-driven server binary built from `durable.deploy`. It reads a
`golem.yaml` subset, registers actors and agents, serves the actor HTTP API and
Durable Streams, and starts the WebSocket bridge on a second port.

## Build and run

```sh
blood build examples_golem.main -o ./golem
./golem plan examples/golem/golem.yaml
./golem deploy examples/golem/golem.yaml --dry-run
./golem deploy examples/golem/golem.yaml
./golem serve examples/golem/golem.yaml
```

Try the actor API and WebSocket bridge in another shell:

```sh
curl -X POST http://127.0.0.1:8081/actors/Counter/demo/call/add -d 3
curl http://127.0.0.1:8081/actors/Counter/demo
```

The WebSocket bridge accepts connections at `ws://127.0.0.1:8082/ws/{stream}`.
Text or binary frames append bytes to the stream; new stream bytes return as
binary frames. Client helpers are `http.WsConn` plus
`durable.stream.ws_stream_url`.

## Config

[`golem.yaml`](golem.yaml) uses the same keys as
[`durable/deploy/README.md`](../../durable/deploy/README.md): `name`,
`listen`, `ws_port`, `storage`, `auth_token`, `actors[]`, and `agents[]`.
Set `ws_port: 0` to disable the bridge. Empty `storage` keeps state in memory;
a path persists actors and sessions as an actor bundle under `<storage>`
(`meta.json`, `events.json`, `records/`, `actors/` SQLite) and streams under
`<storage>/streams`. The generic server provides `ToolExecutor.Empty` and
`HostWorkflowHandler.Empty`; use `durable.host.HostExchange` with your own
layers for custom tools and workflow actors.

The generic handler supports `get`/`state`, `set`, `echo`, `add` (unsigned
integer addition), and stores the input for other methods. For custom methods,
copy this entrypoint and use `durable.host.HostExchange` with your own
`HostHandler`.

## Files

- `main.blood` — program root; provides `std.sys.Host`, reads `std.os.args()`,
  calls `durable.deploy.run_cli`.
- `package.blood` — workspace package `examples_golem`.
- `golem.yaml` — sample config with a `Counter` actor and `echo` agent.
