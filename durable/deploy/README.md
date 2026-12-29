# durable.deploy

A small deployment layer: parse a `golem.yaml` subset, build a
deploy plan, write a deploy manifest, and serve actors, agents, Durable Streams,
and the WebSocket bridge from one config. Pure Blood 0.0.25.

Guides: [Golem mapping](../../docs/guides/golem-mapping.md),
[host services guide](../../docs/guides/host-services.md), and
[upstream docs parity](../../docs/guides/upstream-parity.md). The runnable
binary is in [`examples/golem`](../../examples/golem/README.md).

## Config format

`parse_app_config(text)` and `load_app_config(path)` read YAML through Blood's
`yaml` package. Unknown fields are ignored. Defaults:

```yaml
name: app
listen: 127.0.0.1:8081
ws_port: 8082          # 0 disables the WebSocket bridge
storage: ""            # empty = memory; path = file-backed state and streams
auth_token: null        # optional bearer token for actor and agent routes
actors:
  - type: Counter      # required, unique
    initial_state: "0"
    version: "1"
    ephemeral: false
    snapshot_every: 0
    snapshot_every_ms: 0
    max_attempts: 3
agents:
  - name: echo         # required, unique
    model_url: http://127.0.0.1:11434/v1/chat/completions  # required
    model: llama3.2
    system_prompt: "Answer in one short sentence."
    max_turns: 8
    api_key: null
```

`listen` must be an IPv4 `host:port`; an empty host becomes `127.0.0.1` and
the port must be 1 through 65535. `ws_port` must be at most 65535. Actor types
and agent names must be unique and non-empty. Missing required values in
`actors[].type` or `agents[]` fail parsing. Config helpers:
`actor_def_from_config`, `agent_def_from_config`.

## Plan, deploy, and serve

`durable.deploy` exposes:

| Function | Behavior |
| --- | --- |
| `parse_listen(text)` | Validate `host:port` and return `(host, port)`. |
| `build_plan(config)` | Validate the config, build `DeployPlan` with ordered steps, or return an error string. |
| `render_plan_text(plan)` | Human-readable plan for `plan` and `deploy --dry-run`. |
| `apply_deploy(config, plan, config_path, now_ms)` | Write `<config_dir>/.golem/deploy.json` atomically and return its path. |
| `run_cli(args)` | Run `plan`, `deploy [--dry-run]`, `serve`, or `help`. |
| `serve_app(config)` | Run the config-driven HTTP host, actors, agents, streams, and WebSocket bridge. |

The CLI in [`examples/golem/main.blood`](../../examples/golem/main.blood) uses
`std.os.args()` and `run_cli`:

```sh
blood build examples_golem.main -o ./golem
./golem plan examples/golem/golem.yaml
./golem deploy examples/golem/golem.yaml --dry-run
./golem deploy examples/golem/golem.yaml
./golem serve examples/golem/golem.yaml
```

The default config path is `golem.yaml`. `deploy` writes a manifest beside the
config with resolved host, port, WebSocket port, storage, actors, agents,
steps, and `deployed_at_ms`. `serve` registers each configured actor type,
uses a generic actor handler (`get`/`state`, `set`, `echo`, `add`, and a
fallback that stores the input), configures agents, serves `HostExchange` on
`listen`, and starts `durable.stream.ws_serve(ws_port)` when `ws_port` is not
zero. With empty `storage`, actor and stream state stay in memory. With a
path, actors and sessions use the actor bundle under `<storage>` (`meta.json`,
`events.json`, `records/`, `actors/` SQLite) and streams use
`<storage>/streams`. `serve_app` provides `ToolExecutor.Empty` and
`HostWorkflowHandler.Empty`; custom tools and workflow actors need your own
host layers.

The HTTP listener binds before the worker and WebSocket tasks start, so a busy
port returns an error instead of hanging. `serve_app` needs the host services
(`Fs`, `Clock`, `Net`, `Poll`, `Random`, `Dns`, `TlsRoots`, `Threads`,
`Tasks`) and is meant to run inside a program `main` that provides
`std.sys.Host` (see the example).

## Example config

[`examples/golem/golem.yaml`](../../examples/golem/golem.yaml) defines a
`Counter` actor and an `echo` agent on `127.0.0.1:8081` with the WebSocket
bridge on `127.0.0.1:8082`.

## Limits

- This is a Golem-like config subset and local CLI, not `golem-blood`. It has
  no project generator, hosted control plane, dashboard, OpenAPI output, JWT
  issuance, per-actor policy, or agent sandbox.
- Only IPv4 listen hosts are accepted.
- `serve_app` has no graceful remote shutdown endpoint; stop the process to
  end the server.
- One generic handler serves all configured actors. For custom methods, use
  `durable.host.HostExchange` directly.

## Files and tests

| File | Role |
| --- | --- |
| `config.blood` | `ActorConfig`, `AgentConfig`, `AppConfig`, YAML parsing and actor/agent conversion |
| `deploy.blood` | Listen parsing, plan validation/rendering, manifest path/write |
| `server.blood` | Generic handler, `serve_app`, worker pool, HTTP and WebSocket startup |
| `cli.blood` | `run_cli`, usage text, stdout helper |
| `deploy_tests.blood` | Five tests: YAML parse, listen parse, plan validation/render, manifest write, CLI plan/dry-run/deploy |

Run `blood test durable.deploy` from the repository root.
