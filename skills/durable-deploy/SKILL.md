---
name: durable-deploy
description: Configures and runs the config-driven server with durable.deploy and golem.yaml in bloody-durable. Use when a task involves AppConfig, parse_app_config, build_plan, apply_deploy, run_cli, serve_app, golem.yaml, deploy manifests, the WebSocket bridge port, or the examples/golem binary.
---

# durable-deploy

## Overview

`durable.deploy` parses a `golem.yaml` subset, validates and renders a deploy
plan, writes `.golem/deploy.json`, and serves configured actors, agents,
Durable Streams, and the WebSocket bridge. `examples/golem` is the runnable
binary.

Read [`durable/deploy/README.md`](../../durable/deploy/README.md),
[`examples/golem/README.md`](../../examples/golem/README.md), and the
[Golem mapping](../../docs/guides/golem-mapping.md).

## Use it when

- A task needs `golem.yaml` parsing or defaults.
- A server should register actor types and agent definitions from config.
- A task needs `plan`, `deploy [--dry-run]`, or `serve` behavior.
- The WebSocket bridge should run beside the actor HTTP API.

**Do NOT use when:**

- You need custom actor methods; use `durable.host.HostExchange` directly.
- You need a hosted control plane, OpenAPI, JWT issuance, or an agent sandbox;
  those are outside this package.

## Workflow

1. Write or edit config with `name`, `listen`, `ws_port`, `storage`,
   `auth_token`, `actors[]` (`type` required), and `agents[]` (`name` and
   `model_url` required). Set `ws_port: 0` to disable the bridge.
2. Validate with `build_plan(config)`; check `parse_listen` for IPv4
   `host:port`.
3. Use `run_cli(["plan", path])`, `run_cli(["deploy", path, "--dry-run"])`,
   or `run_cli(["deploy", path])`; `deploy` writes
   `<config_dir>/.golem/deploy.json`.
4. Run `serve_app(config)` from a program root that provides `std.sys.Host`;
   the example does this with `std.os.args()` in `examples/golem/main.blood`.
5. Actor types and agent names must be unique. The built-in handler handles
   `get`/`state`, `set`, `echo`, `add`, and stores input for other methods.

## Verify

```sh
blood check
blood test durable.deploy
blood build examples_golem.main -o /tmp/bloody_golem_test
```

## Common mistakes

| Mistake | Fix |
| --- | --- |
| Passing a non-IPv4 listen host | Use an IPv4 address such as `127.0.0.1:8081` |
| Expecting `deploy --dry-run` to write a manifest | Dry run prints the plan only; run `deploy` without the flag to write it |
| Calling `serve_app` without host layers | Provide `std.sys.Host` in the program `main` |
| Expecting custom actor methods from `golem.yaml` | Use a custom `HostHandler` with `HostExchange` |
