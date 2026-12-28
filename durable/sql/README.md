# durable.sql

Per-actor SQLite storage and journaled SQL steps for `durable.actors`, built on
Blood's `sql`, `sql.sqlite`, and `bsqlite` packages. Pure Blood 0.0.25; there
is no ORM, connection pool, Postgres, MySQL, or Ignite layer.

Guides: [durable actors guide](../../docs/guides/durable-actors.md),
[Golem mapping](../../docs/guides/golem-mapping.md),
[host services guide](../../docs/guides/host-services.md), and
[upstream docs parity](../../docs/guides/upstream-parity.md).

## What it does

- One SQLite database per actor at
  `<root>/actors/<type>/<id>.sqlite`. Type and id are safe path segments;
  other strings become a BLAKE3 hash segment (`h_...`), so `..` and slashes
  stay inside the actor root.
- Direct helpers: `exec`, `exec_script`, `migrate`, `query`, `query_as<T>`,
  `scalar_i64`, `scalar_text`, and `check`.
- Journaled actor steps: `step_exec` and `step_query` record a result through
  `ActorCtx.replay_step` / `record_step`. Replay returns the recorded change
  count or rows without running SQL again.
- `SqlValue` values (`Null`, `Bool`, `Int`, `Real`, `Text`, `Blob`) with
  `to_sql` / `from_sql` and constructors `SqlValue.text`, `.int`, `.bool`,
  `.null`.
- SQL errors map to `ActorError` with code `sql_error`.

## Quick start

```blood
@derive(sql.Row)
struct NoteRow {
    pub body: str,
}

provide { std.sys.Clock.Live, std.sys.MemFs } {
    durable.sql.exec_script("/data/app".clone(), "Note".clone(), "n1".clone(),
        "CREATE TABLE notes(id INTEGER PRIMARY KEY, body TEXT)")?
    let inserted: i64 = durable.sql.exec(
        "/data/app".clone(), "Note".clone(), "n1".clone(),
        "INSERT INTO notes(body) VALUES(?)",
        [durable.sql.SqlValue.text("hello".clone())])?
    assert inserted == 1i64
    let rows: Vec<NoteRow> = durable.sql.query_as<NoteRow>(
        "/data/app".clone(), "Note".clone(), "n1".clone(),
        "SELECT body FROM notes", [])?
    let count: i64 = durable.sql.scalar_i64(
        "/data/app".clone(), "Note".clone(), "n1".clone(),
        "SELECT COUNT(*) FROM notes", [])?
    let status: str = durable.sql.check(
        "/data/app".clone(), "Note".clone(), "n1".clone())?
    assert status == "ok"
}
```

## Journaled steps in an actor handler

```blood
fn write_note(mut ctx: durable.actors.ActorCtx) -> Result<str, durable.actors.ActorError>
    needs { std.sys.Clock, std.sys.Fs } {
    let _ = durable.sql.step_exec(
        mut ctx,
        "/data/app".clone(),
        "insert".clone(),
        "INSERT INTO journal(body) VALUES(?)",
        [durable.sql.SqlValue.text(ctx.input.clone())])?
    let rows: Vec<Vec<durable.sql.SqlValue>> = durable.sql.step_query(
        mut ctx,
        "/data/app".clone(),
        "count".clone(),
        "SELECT COUNT(*) FROM journal",
        [])?
    .Ok("${rows.len()}")
}
```

Each `step_exec` / `step_query` records its statement and parameters as the
step input. Repeating the same call replays the stored result. Changing the
SQL, parameters, or root for an existing step name returns the actor's
`bad_value` replay error.

## Migrations

`migrate(root, actor_type, actor_id, Vec<sql.Migration>)` uses Blood's SQL
migration runner and returns the number of migrations applied. A second run
with the same migrations returns `0`. `exec` and `migrate` can create missing
actor directories; the package opens SQLite with `busy_ms = 1000`.

## Limits

- SQLite is single-node file storage. Do not share a database file between
  processes or actors; each actor id maps to one file under `<root>`.
- There is no connection pool, ORM, query profiler, or Postgres/MySQL/Ignite
  adapter.
- Journaled steps must run inside an actor handler that can suspend and
  replay; direct `exec` / `query` calls are not journaled.
- `step_exec` / `step_query` record the result after the SQL call; a process
  crash during that call can rerun the statement on recovery. Use idempotent
  statements or unique keys when that matters.

## Files

| File | Role |
| --- | --- |
| `types.blood` | `SqlValue`, conversions, `StepRequest` |
| `lib.blood` | Path mapping, direct SQL helpers, migrations, integrity check, journaled steps |
| `sql_tests.blood` | Five tests: path safety, CRUD/typed rows/integrity, actor isolation, migrations, journaled replay |

Run `blood test durable.sql` from the repository root.
