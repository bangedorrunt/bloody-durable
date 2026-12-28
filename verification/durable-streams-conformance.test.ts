import { runConformanceTests } from "@durable-streams/server-conformance-tests"

const longPollMs = Number(process.env.LONG_POLL_TIMEOUT_MS ?? "25000")

runConformanceTests({
  baseUrl: process.env.CONFORMANCE_URL ?? "http://127.0.0.1:8080",
  longPollTimeoutMs: longPollMs,
})
