# parity

Versioned sync contract between this repository and its upstream references:
Golem (Blood-golem), Rivet Actors, Durable Streams and XState.

The reader-facing guide is
[`docs/guides/upstream-parity.md`](../docs/guides/upstream-parity.md). It maps
all surfaces to local guides and lists the gaps.

## Files

| File | Role |
| --- | --- |
| `contract.json` | Pinned source versions and per-surface mapping with status, local package, symbols, tests and notes |
| `contract.blood` | Parser, validator, order-independent fingerprint, drift check, coverage and open-gap reporting |
| `contract_tests.blood` | 4 tests for parsing, validation, fingerprint stability, drift and malformed contracts |

## Status values

- `full`: the local package covers the surface and has tests.
- `adapted`: the behavior is present with a documented local difference.
- `not_hosted`: a hosted service feature outside a library.
- `missing`: a known gap that needs work.

## Update workflow

1. Run `check_drift(contract, upstream_versions)` when an upstream moves.
2. Review changed surfaces and bump `sources[].version` in `contract.json`.
3. Update symbols, tests and notes; run `blood test parity`.
4. Keep `contract_version` at `1` for additive changes; bump it for schema
   changes and keep the parser compatible with older contracts.

The contract tests use a small fixture; validate `contract.json` itself with
any JSON schema check or by loading it into the same parser when you wire a
CI job.

Run `blood test parity` from the repository root.
