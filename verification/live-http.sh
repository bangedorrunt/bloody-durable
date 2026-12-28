#!/usr/bin/env bash
set -u
BASE="${BASE:-http://127.0.0.1:8080}"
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

header() {
  if grep -qi "^$2:.*$3" "$HDR"; then
    pass=$((pass + 1))
    printf 'ok   %s\n' "$1"
  else
    fail=$((fail + 1))
    printf 'FAIL %s: missing header %s matching %s\n' "$1" "$2" "$3"
    tr -d '\r' < "$HDR" | sed 's/^/     /'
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

code="$(http -X PUT "$BASE/live/one" -H 'Content-Type: text/plain')"
eq "create status" 201 "$code"
header "create offset" 'Stream-Next-Offset' '00000000000000000000'
header "create location" 'Location' "$BASE/live/one"

code="$(http -X PUT "$BASE/live/one" -H 'Content-Type: text/plain')"
eq "idempotent create status" 200 "$code"

code="$(http -X PUT "$BASE/live/one" -H 'Content-Type: application/json')"
eq "config mismatch status" 409 "$code"
body "config mismatch code" 'config_mismatch'

code="$(http -X POST "$BASE/live/one" -H 'Content-Type: text/plain' --data-binary 'hello')"
eq "append status" 204 "$code"
header "append offset" 'Stream-Next-Offset' '00000000000000000005'

code="$(http -X POST "$BASE/live/one" -H 'Content-Type: text/plain' --data-binary ' world')"
eq "second append status" 204 "$code"
header "second append offset" 'Stream-Next-Offset' '00000000000000000011'

code="$(http "$BASE/live/one?offset=-1")"
eq "read status" 200 "$code"
eq "read body" 'hello world' "$(cat "$BODY")"
header "read up to date" 'Stream-Up-To-Date' 'true'
header "read etag" 'ETag' '00000000000000000011'
header "read offset" 'Stream-Next-Offset' '00000000000000000011'
etag="$(tr -d '\r' < "$HDR" | awk -F': ' 'tolower($1)=="etag" {print $2}')"

code="$(http "$BASE/live/one?offset=-1" -H "If-None-Match: ${etag}")"
eq "conditional read status" 304 "$code"
header "conditional read offset" 'Stream-Next-Offset' '00000000000000000011'

code="$(http "$BASE/live/one?offset=00000000000000000005")"
eq "offset read status" 200 "$code"
eq "offset read body" ' world' "$(cat "$BODY")"

code="$(http -I "$BASE/live/one")"
eq "head status" 200 "$code"
header "head offset" 'Stream-Next-Offset' '00000000000000000011'
header "head content type" 'Content-Type' 'text/plain'

code="$(http "$BASE/live/one?offset=00000000000000000011")"
eq "empty catch-up status" 200 "$code"
eq "empty catch-up body" '' "$(cat "$BODY")"
header "empty catch-up up to date" 'Stream-Up-To-Date' 'true'

code="$(http -X PUT "$BASE/live/json" -H 'Content-Type: application/json')"
eq "json create status" 201 "$code"
code="$(http -X POST "$BASE/live/json" -H 'Content-Type: application/json' --data-binary '[{"n":1},{"n":2}]')"
eq "json append status" 204 "$code"
header "json batch offset" 'Stream-Next-Offset' '00000000000000000002'
code="$(http "$BASE/live/json?offset=-1")"
eq "json read status" 200 "$code"
body "json read values" '{"n":1}'
body "json read values 2" '{"n":2}'

code="$(http -X POST "$BASE/live/json" -H 'Content-Type: application/json' --data-binary '[]')"
eq "empty json array rejected" 400 "$code"
body "empty json error code" 'empty_array'

prod=(-H 'Content-Type: application/json' -H 'Producer-Id: w' -H 'Producer-Epoch: 0')
code="$(http -X POST "$BASE/live/json" "${prod[@]}" -H 'Producer-Seq: 0' --data-binary '{"n":3}')"
eq "producer append status" 200 "$code"
header "producer epoch echo" 'Producer-Epoch' '0'
header "producer seq echo" 'Producer-Seq' '0'

code="$(http -X POST "$BASE/live/json" "${prod[@]}" -H 'Producer-Seq: 0' --data-binary '{"n":3}')"
eq "producer duplicate status" 204 "$code"
header "producer duplicate offset" 'Stream-Next-Offset' '00000000000000000003'

code="$(http -X POST "$BASE/live/json" "${prod[@]}" -H 'Producer-Seq: 2' --data-binary '{"n":5}')"
eq "producer gap status" 409 "$code"
header "producer expected seq" 'Producer-Expected-Seq' '1'
header "producer received seq" 'Producer-Received-Seq' '2'

code="$(http -X POST "$BASE/live/json" -H 'Content-Type: application/json' -H 'Producer-Id: w' -H 'Producer-Epoch: 1' -H 'Producer-Seq: 0' --data-binary '{"n":4}')"
eq "producer epoch bump status" 200 "$code"
code="$(http -X POST "$BASE/live/json" "${prod[@]}" -H 'Producer-Seq: 1' --data-binary '{"n":6}')"
eq "stale producer epoch status" 403 "$code"
header "stale producer epoch current" 'Producer-Epoch' '1'

code="$(http -X POST "$BASE/live/json" -H 'Content-Type: application/json' -H 'Producer-Id: w' -H 'Producer-Epoch: 1')"
eq "partial producer headers status" 400 "$code"
body "partial producer headers code" 'partial_producer_headers'

code="$(http -X PUT "$BASE/live/seq" -H 'Content-Type: text/plain')"
eq "seq stream create" 201 "$code"
code="$(http -X POST "$BASE/live/seq" -H 'Content-Type: text/plain' -H 'Stream-Seq: b' --data-binary 'b')"
eq "stream seq first" 204 "$code"
code="$(http -X POST "$BASE/live/seq" -H 'Content-Type: text/plain' -H 'Stream-Seq: a' --data-binary 'a')"
eq "stream seq regression" 409 "$code"
body "stream seq regression code" 'seq_regression'

code="$(http -X PUT "$BASE/live/fork" -H 'Stream-Forked-From: /live/one' -H 'Stream-Fork-Offset: 00000000000000000005')"
eq "fork create status" 201 "$code"
header "fork inherited offset" 'Stream-Next-Offset' '00000000000000000005'
header "fork inherited content type" 'Content-Type' 'text/plain'
code="$(http "$BASE/live/fork?offset=-1")"
eq "fork read body" 'hello' "$(cat "$BODY")"
code="$(http -X POST "$BASE/live/fork" -H 'Content-Type: text/plain' --data-binary '!')"
eq "fork append status" 204 "$code"
code="$(http "$BASE/live/fork?offset=-1")"
eq "fork read after append" 'hello!' "$(cat "$BODY")"

code="$(http -X DELETE "$BASE/live/one")"
eq "delete status" 204 "$code"
code="$(http "$BASE/live/one?offset=-1")"
eq "deleted read status" 410 "$code"
body "deleted gone code" 'gone'
code="$(http -I "$BASE/live/one")"
eq "deleted head status" 410 "$code"
code="$(http -X PUT "$BASE/live/one" -H 'Content-Type: text/plain')"
eq "recreate deleted stream status" 409 "$code"
code="$(http "$BASE/live/fork?offset=-1")"
eq "fork survives source delete" 'hello!' "$(cat "$BODY")"

code="$(http -X PUT "$BASE/live/close" -H 'Content-Type: text/plain')"
eq "close stream create" 201 "$code"
code="$(http -X POST "$BASE/live/close" -H 'Content-Type: text/plain' --data-binary 'x')"
eq "close stream append" 204 "$code"
code="$(http -X POST "$BASE/live/close" -H 'Stream-Closed: true')"
eq "close request status" 204 "$code"
header "close response flag" 'Stream-Closed' 'true'
code="$(http "$BASE/live/close?offset=-1")"
eq "closed read status" 200 "$code"
header "closed read flag" 'Stream-Closed' 'true'
code="$(http -X POST "$BASE/live/close" -H 'Content-Type: text/plain' --data-binary 'y')"
eq "append after close status" 409 "$code"
header "append after close flag" 'Stream-Closed' 'true'

python3 -c "import sys; sys.stdout.buffer.write(b'x' * 1048577)" > "$TMP/big"
code="$(http -X POST "$BASE/live/close" -H 'Content-Type: text/plain' --data-binary "@$TMP/big")"
eq "oversized append status" 413 "$code"

code="$(http "$BASE/live/missing?offset=-1")"
eq "missing stream read status" 404 "$code"
body "missing stream code" 'not_found'
code="$(http "$BASE/live/json?offset=bad")"
eq "invalid offset status" 400 "$code"
body "invalid offset code" 'invalid_offset'
code="$(http "$BASE/live/json?offset=now&live=bogus")"
eq "invalid live status" 400 "$code"
body "invalid live code" 'invalid_live'
code="$(http "$BASE/live/json?live=long-poll")"
eq "missing live offset status" 400 "$code"
body "missing live offset code" 'missing_offset'

code="$(http -X PUT "$BASE/live/lp" -H 'Content-Type: text/plain')"
eq "long-poll stream create" 201 "$code"
code="$(http "$BASE/live/lp?offset=now&live=long-poll&timeout_ms=20")"
eq "long-poll timeout status" 204 "$code"
header "long-poll timeout up to date" 'Stream-Up-To-Date' 'true'
header "long-poll cursor" 'Stream-Cursor' '.'

code="$(http -X PUT "$BASE/live/bin" -H 'Content-Type: application/octet-stream')"
eq "binary stream create" 201 "$code"
printf '\377\000\001' > "$TMP/bin"
code="$(http -X POST "$BASE/live/bin" -H 'Content-Type: application/octet-stream' --data-binary "@$TMP/bin")"
eq "binary append status" 204 "$code"
code="$(http "$BASE/live/bin?offset=-1")"
eq "binary read status" 200 "$code"
code="$(http "$BASE/live/bin?offset=-1&live=sse&timeout_ms=50")"
eq "binary sse status" 200 "$code"
header "binary sse base64" 'stream-sse-data-encoding' 'base64'
body "binary sse data frame" 'event: data'
body "binary sse control frame" 'event: control'

code="$(http -X PUT "$BASE/live/sse" -H 'Content-Type: text/plain')"
eq "sse stream create" 201 "$code"
curl -sS -N --max-time 4 "$BASE/live/sse?offset=now&live=sse" > "$TMP/sse.out" &
sse_pid=$!
sleep 0.4
code="$(http -X POST "$BASE/live/sse" -H 'Content-Type: text/plain' --data-binary 'live1')"
eq "sse live append status" 204 "$code"
sleep 0.4
code="$(http -X POST "$BASE/live/sse" -H 'Stream-Closed: true')"
eq "sse live close status" 204 "$code"
wait "$sse_pid"
sse_exit=$?
eq "sse connection closed" 0 "$sse_exit"
if grep -q 'event: control' "$TMP/sse.out" && grep -q 'data:live1' "$TMP/sse.out" && grep -q 'streamClosed' "$TMP/sse.out"; then
  pass=$((pass + 1))
  printf 'ok   sse live control data closure\n'
else
  fail=$((fail + 1))
  printf 'FAIL sse live frames\n'
  sed 's/^/     /' "$TMP/sse.out"
fi

code="$(http -X PUT "$BASE/events/a" -H 'Content-Type: text/plain')"
eq "subscription stream create" 201 "$code"
cfg='{"type":"pull-wake","pattern":"events/*","wake_stream":"live/wake","lease_ttl_ms":5000}'
code="$(http -X PUT "$BASE/live/wake" -H 'Content-Type: application/json')"
eq "wake stream create" 201 "$code"
code="$(http -X PUT "$BASE/__ds/subscriptions/sub-1" -H 'Content-Type: application/json' --data-binary "$cfg")"
eq "subscription create status" 201 "$code"
body "subscription create id" '"id":"sub-1"'
code="$(http -X PUT "$BASE/__ds/subscriptions/sub-1" -H 'Content-Type: application/json' --data-binary "$cfg")"
eq "subscription re-put status" 200 "$code"
code="$(http -X POST "$BASE/events/a" -H 'Content-Type: text/plain' --data-binary 'one')"
eq "subscribed append status" 204 "$code"
code="$(http "$BASE/live/wake?offset=-1")"
eq "wake read status" 200 "$code"
body "wake emitted" '"type":"wake"'
body "wake subscription id" '"subscription_id":"sub-1"'
code="$(http -X POST "$BASE/__ds/subscriptions/sub-1/claim" -H 'Content-Type: application/json' --data-binary '{"worker":"worker-1"}')"
eq "claim status" 200 "$code"
body "claim wake id" '"wake_id"'
body "claim token" '"token"'
cp "$BODY" "$TMP/claim.json"
wake_id="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['wake_id'])" "$TMP/claim.json")"
token="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['token'])" "$TMP/claim.json")"
gen="$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['generation'])" "$TMP/claim.json")"
ack="{\"wake_id\":\"${wake_id}\",\"generation\":${gen},\"acks\":[{\"stream\":\"events/a\",\"offset\":\"00000000000000000003\"}],\"done\":true}"
code="$(http -X POST "$BASE/__ds/subscriptions/sub-1/ack" -H "Authorization: Bearer ${token}" -H 'Content-Type: application/json' --data-binary "$ack")"
eq "ack status" 200 "$code"
body "ack ok" '"ok":true'
code="$(http -X POST "$BASE/__ds/subscriptions/sub-1/ack" -H "Authorization: Bearer ${token}" -H 'Content-Type: application/json' --data-binary "$ack")"
eq "stale ack status" 409 "$code"
body "stale ack fenced" 'FENCED'
code="$(http -X DELETE "$BASE/__ds/subscriptions/sub-1")"
eq "subscription delete status" 204 "$code"
code="$(http "$BASE/__ds/jwks.json")"
eq "jwks status" 200 "$code"
body "jwks keys" '"keys"'

printf '\n%d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
