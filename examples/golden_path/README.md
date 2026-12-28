# examples/golden_path

One short durable-actor example. It defines an approval actor, records a
durable step, survives two restarts, and waits for a human decision.

## Build and run

```sh
blood build examples_golden_path.main -o ./golden-path
./golden-path
```

The example resets `.golden_path/actors` on each run. Expected output:

```text
1. start at t=1000: status=waiting
   recorded step `draft`; timer set for t=2000
2. restart at t=2000: status=waiting, timer resumed
   waiting for approval on promise <id>
3. restart at t=2600 + approval: status=approved
   summary=order for 2 widgets; decision=approved by Sam
   oplog entries=1; completed calls=1
```

## What it shows

1. `OrderState` is a typed JSON record stored in the actor state string.
2. `ActorSystem.call` runs `approval_handler`. The handler records `draft` with
   `ActorCtx.durable_step`, then sleeps until `t=2000`.
3. A new `ActorSystem.new_file` loads the saved snapshot. `recover` resumes the
   timer and replays the recorded step without calling `draft_summary` again.
4. The actor creates a promise and waits for approval.
5. A second restart completes the promise, `resume` finishes the call, and the
   final state is `approved`.

## Files

- `main.blood` — runnable program: state type, handler, restart flow.
- `package.blood` — workspace package `examples_golden_path`.
