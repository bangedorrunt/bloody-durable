# Skills

Repo-local agent skills for working with `bloody-durable`. Each skill is a
short, task-oriented entry point; the longer explanations and API tables live
in [`docs/guides/`](../docs/guides/).

## Skills

| Skill | Use when |
| --- | --- |
| [`bloody-durable`](bloody-durable/SKILL.md) | Choosing a package, orienting in the repository, or following repo conventions |
| [`durable-stream`](durable-stream/SKILL.md) | Building streams, SSE, typed clients, subscriptions, or webhooks |
| [`durable-execution`](durable-execution/SKILL.md) | Building durable runs, leases, retries, parks, signals, cron, or recovery |
| [`durable-workflow`](durable-workflow/SKILL.md) | Building multi-step workflows with replay, sleeps, signals, sagas, or history |
| [`durable-host`](durable-host/SKILL.md) | Serving actor HTTP routes, webhooks, journaled agent turns, LLM helpers, or shared stream routes |
| [`durable-deploy`](durable-deploy/SKILL.md) | Configuring `golem.yaml`, deploy plan/manifest, CLI, and the config-driven server |
| [`xstate`](xstate/SKILL.md) | Modeling statecharts, JSON machines, deterministic actors, timers, or rejections |

## Install

Copy or symlink a skill folder into your agent's skills directory. For
example, with the `~/.agents/skills` convention:

```sh
ln -s "$PWD/skills/bloody-durable" ~/.agents/skills/bloody-durable
ln -s "$PWD/skills/durable-stream" ~/.agents/skills/durable-stream
ln -s "$PWD/skills/durable-execution" ~/.agents/skills/durable-execution
ln -s "$PWD/skills/durable-workflow" ~/.agents/skills/durable-workflow
ln -s "$PWD/skills/durable-host" ~/.agents/skills/durable-host
ln -s "$PWD/skills/durable-deploy" ~/.agents/skills/durable-deploy
ln -s "$PWD/skills/xstate" ~/.agents/skills/xstate
```

Each `SKILL.md` has YAML frontmatter with a `name` matching its directory and
a single-line `description` with "Use when..." triggers. The skills link to
the repository guides with relative paths; symlinking keeps those links
resolving to this checkout.

## Conventions

- Skills are concise workflows, not full API references. Put detailed tables
  and examples in `docs/guides/` and package READMEs.
- Keep Blood examples accurate to the actual package APIs and syntax.
- Do not reintroduce a runtime `verify` dependency; `verify` is test-only.
- Run `blood check`, `blood test`, `blood lint`, and `blood run examples`
  before shipping changes.
