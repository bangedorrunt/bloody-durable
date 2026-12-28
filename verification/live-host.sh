#!/usr/bin/env bash
set -u
BASE="${BASE:-http://127.0.0.1:8081}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
HDR="$TMP/headers"
BODY="$TMP/body"
pass=0
fail=0

http() {
  curl -sS --max-time 10 -D "$HDR" -o "$BODY" -w '%{http_code}' "$@"
}

eq() {
  if [ "$2" = "$3" ]; then
    pass=$((pass + 1))
    printf 'ok   %s\n' "$1"
  else
    fail=$((fail + 1))
    printf 'FAIL %s: expected [%s], got [%s]\n' "$1" "$2" "$3"
  fi
}

body() {
  if grep -q -- "$2" "$BODY"; then
    pass=$((pass + 1))
    printf 'ok   %s\n' "$1"
  else
    fail=$((fail + 1))
    printf 'FAIL %s: body does not contain %s\n' "$1" "$2"
    sed 's/^/     /' "$BODY"
  fi
}

code="$(http -X POST "$BASE/actors/Counter/demo/call/add" --data-binary '3')"
eq "actor add status" 200 "$code"
body "actor add output" '"output":"3"'
body "actor add completed" '"status":"completed"'

code="$(http "$BASE/actors/Counter/demo")"
eq "actor view status" 200 "$code"
body "actor view state" '"state":"3"'
body "actor view idle" '"status":"idle"'

code="$(http -X POST "$BASE/actors/Counter/demo/call/add" -H 'Idempotency-Key: k1' --data-binary '2')"
eq "idempotent add status" 200 "$code"
body "idempotent add output" '"output":"5"'
code="$(http -X POST "$BASE/actors/Counter/demo/call/add" -H 'Idempotency-Key: k1' --data-binary '9')"
eq "repeated idempotent call status" 200 "$code"
body "repeated idempotent call output" '"output":"5"'
code="$(http "$BASE/actors/Counter/demo")"
body "repeated idempotent call keeps state" '"state":"5"'

code="$(http "$BASE/actors/Counter/demo/history")"
eq "actor history status" 200 "$code"
body "actor history has add" '"method":"add"'
body "actor history has idempotent key" '"key":"k1"'

code="$(http "$BASE/actors/Counter/missing")"
eq "missing actor view status" 404 "$code"
body "missing actor view code" '"code":"not_found"'

code="$(http -X POST "$BASE/actors/Counter/demo/call/pay" --data-binary '')"
eq "pay call waiting status" 202 "$code"
body "pay call waiting state" '"status":"waiting"'

code="$(http "$BASE/actors/Counter/demo/promises")"
eq "promises list status" 200 "$code"
body "promises list incomplete" '"completed":false'
promise_id="$(sed -n 's/.*"id":"\([^"]*\)".*/\1/p' "$BODY")"
promise_url="$(sed -n 's/.*"url":"\([^"]*\)".*/\1/p' "$BODY")"
eq "promise id parsed" 1 "$([ -n "$promise_id" ] && echo 1 || echo 0)"
eq "promise url uses host base" "$BASE/webhooks/counter/$promise_id" "$promise_url"

code="$(http -X POST "$BASE/webhooks/counter/$promise_id" --data-binary 'paid')"
eq "webhook complete status" 200 "$code"
body "webhook complete result" '"completed":true'
body "webhook complete value" '"paid"'

code="$(http "$BASE/actors/Counter/demo")"
eq "actor resumed status" 200 "$code"
body "actor resumed state" '"state":"paid"'
body "actor resumed idle" '"status":"idle"'

code="$(http "$BASE/webhooks/counter/$promise_id")"
eq "webhook promise status" 200 "$code"
body "webhook promise completed" '"completed":true'
body "webhook promise value" '"value":"paid"'

code="$(http -X POST "$BASE/webhooks/counter/missing" --data-binary 'x')"
eq "unknown webhook status" 404 "$code"
body "unknown webhook code" '"code":"not_found"'

code="$(http -X PUT "$BASE/actors/Counter/demo/streams/events/one" -H 'Content-Type: text/plain')"
eq "actor stream create status" 201 "$code"
code="$(http -X POST "$BASE/actors/Counter/demo/streams/events/one" -H 'Content-Type: text/plain' --data-binary 'hello')"
eq "actor stream append status" 204 "$code"
code="$(http "$BASE/actors/Counter/demo/streams/events/one?offset=-1")"
eq "actor stream read status" 200 "$code"
eq "actor stream read body" 'hello' "$(cat "$BODY")"
code="$(http "$BASE/actors/Counter/demo/events/one?offset=-1")"
eq "actor stream underlying path status" 200 "$code"
eq "actor stream underlying path body" 'hello' "$(cat "$BODY")"

code="$(http -X POST "$BASE/agents/echo/runs/r1/turns/abc" --data-binary 'hi')"
eq "bad agent turn status" 400 "$code"
body "bad agent turn code" '"code":"invalid_turn"'
code="$(http -X POST "$BASE/agents/missing/runs/r1/turns/0" --data-binary 'hi')"
eq "missing agent status" 404 "$code"
body "missing agent code" '"code":"not_found"'
code="$(http "$BASE/agents/missing/runs/r1")"
eq "missing agent run status" 404 "$code"

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
