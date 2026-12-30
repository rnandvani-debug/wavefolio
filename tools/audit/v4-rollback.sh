#!/bin/bash
# Rollback rehearsal on a disposable copy. Nothing in the repository or on the live site is touched.
# bash tools/audit/v4-rollback.sh FROZEN_DIR REPLAY_OVER BARS OUT.json      BASE_COMMIT defaults to the release before V4
set -u; FZ=$1; OVER=$2; BARS=$3; OUT=$4; BASE=${BASE_COMMIT:-0fd6ea9}; ROOT=$(cd "$(dirname "$0")/../.." && pwd); T=$(mktemp -d /tmp/wf-rollback-XXXX); R=(); N=0; F=0
ck() { N=$((N+1)); local ok=true; if ! eval "$2" >/dev/null 2>&1; then ok=false; F=$((F+1)); echo "FAIL $1"; fi; R+=("{\"id\":\"G04\",\"ok\":$ok,\"what\":\"rollback: $1\"}"); }
git clone -q --no-hardlinks "$ROOT" "$T/c" && cd "$T/c" && git checkout -q "$(git -C "$ROOT" rev-parse HEAD)"; git -C "$ROOT" diff HEAD | git apply --allow-empty 2>/dev/null; (cd "$ROOT" && git ls-files -o --exclude-standard) | while read -r f; do mkdir -p "$(dirname "$f")"; cp "$ROOT/$f" "$f"; done
git add -A; git -c user.name=t -c user.email=t@example.invalid commit -qm candidate --allow-empty; CAND=$(git rev-parse HEAD^{tree})
mkdir -p "$T/ledger/vcp"; cp "$FZ"/data/{signals,ema-signals,exit-books,top-history,top-forward}.json "$T/ledger/"; sum() { (cd "$T/ledger" && find . -type f | sort | xargs sha256sum | sha256sum); };
serve() { FROZEN_DIR=$FZ FROZEN_OVER=$OVER SITE_DIR=$PWD/public PORT=8899 node tools/e2e/frozen.mjs >/dev/null 2>&1 & S=$!; sleep 1; }; stop() { kill $S; wait $S 2>/dev/null; }
probe() { node -e "const{chromium}=require('playwright');(async()=>{const b=await chromium.launch(),p=await(await b.newContext()).newPage();let n=0;p.on('request',r=>{if(/data\/vcp/.test(r.url()))n++});await p.goto('http://localhost:8899/#/vcp');await p.waitForSelector('.vc-c');await p.waitForTimeout(700);const s=await p.locator('.v4-strip').count();await p.goto('http://localhost:8899/#/performance');await p.waitForSelector('#p3-acc table');const e=await p.locator('[data-eng=\"vcp\"],[data-eng=\"live\"]').count(),t=await p.innerText('#p3-acc');await b.close();console.log([n>0,s,e,/25\.6%/.test(t)].join(' '))})()"; }
on() { sed -i -E "s/(vcpRecord|vcpResults|signalFacts): false/\1: true/g" public/switches.js; }; off() { sed -i -E "s/(vcpRecord|vcpResults|signalFacts): (true|'hold')/\1: false/g" public/switches.js; }
job() { rm -rf "$T/w"; mkdir -p "$T/w"; node scripts/vcp-worker.mjs --bars "$BARS" --universe "$FZ/data/universe.json" --signals "$FZ/data/signals.json" --ema "$FZ/data/ema-signals.json" --prev "$T/ledger" --out "$T/w" --at 2026-12-29T10:25:00.000Z; }
# a record made by the job itself, so that there is something to keep
on; job >"$T/j0" 2>&1; cp "$T"/w/vcp/*.json "$T/ledger/vcp/"; mkdir -p "$T/ledger/signal-facts"; cp "$T"/w/signal-facts/*.json "$T/ledger/signal-facts/"; L0=$(sum); ck "the job writes a first record on the disposable copy" "[ -s $T/ledger/vcp/record.json ] && [ -s $T/ledger/vcp/state.json ]"; off
# 1 switched on, as it would be after release
on; serve; A=$(probe); stop; ck "switched on: results row, VCP choice and 25.6% are there" "[ '$A' = 'true 1 1 true' ]"
# 2 switched off again: no request, no row, no choice, and the daily job does nothing
off; serve; B=$(probe); stop; ck "switched off: no VCP request, row or choice, the wave figure unchanged" "[ '$B' = 'false 0 0 true' ]"
node scripts/vcp-worker.mjs >"$T/w.log" 2>&1; ck "switched off: the daily job ends at once and writes no file" "[ $? = 0 ] && [ ! -e public/data/vcp ] && [ ! -e public/data/signal-facts ]"
# on hold: the published record goes into the next version unchanged (the "site" here is the local ledger folder)
sed -i -E "s/(vcpRecord|signalFacts): false/\1: 'hold'/g" public/switches.js; (cd "$T/ledger" && mkdir -p ../site && ln -sfn ../ledger ../site/data); node -e "require('http').createServer((q,s)=>{const f='$T/site'+q.url.split('?')[0];require('fs').readFile(f,(e,d)=>{s.writeHead(e?404:200);s.end(d||'')})}).listen(8898)" & H=$!; sleep 0.7; mkdir -p public/data; for f in universe signals ema-signals; do cp "$FZ/data/$f.json" public/data/; done; URL=http://localhost:8898 node scripts/vcp-worker.mjs --out "$T/hold" >"$T/h.log" 2>&1; kill $H; wait $H 2>/dev/null
ck "on hold: the published record goes on unchanged and nothing is added" "grep -q 'on hold' $T/h.log && for f in record state journal; do cmp $T/ledger/vcp/\$f.json $T/hold/vcp/\$f.json || exit 1; done && cmp $T/ledger/signal-facts/index.json $T/hold/signal-facts/index.json"; git clean -fdq public/data; off
ck "switched off: records and signal logs are byte for byte as before" "[ \"\$(sum)\" = '$L0' ]"
# 3 the whole release taken back
git -c user.name=t -c user.email=t@example.invalid rm -rq --cached . ; git read-tree -u --reset "$BASE"; git clean -fdq
ck "taken back: every file equals the release before V4" "git diff --quiet $BASE -- . && [ -z \"\$(git ls-files -o --exclude-standard)\" ]"
node --test tests/*.test.mjs >"$T/t.log" 2>&1; ck "taken back: the older unit tests pass" "grep -q '^# fail 0' $T/t.log"; serve; C=$(probe 2>/dev/null); stop; ck "taken back: the older pages open with 25.6% and no VCP results" "[ '$C' = '${BASE_SAYS:-false 0 0 true}' ]"
ck "taken back: the VCP record and the older logs still exist unchanged" "[ \"\$(sum)\" = '$L0' ]"
# 4 the candidate put back and tried once more
git read-tree -u --reset "$CAND"; ck "put back: the candidate is the same tree" "[ \"\$(git write-tree)\" = '$CAND' ]"; node --test tests/*.test.mjs >"$T/t2.log" 2>&1; ck "put back: all unit tests pass" "grep -q '^# fail 0' $T/t2.log"
on; job >"$T/j1" 2>&1; ck "put back: the daily job continues the same record" "grep -q again $T/w/vcp/record.json"; off; ck "after everything: the original logs are untouched" "[ \"\$(sum)\" = '$L0' ]"
(IFS=,; echo "[${R[*]}]") >"$OUT"; [ $F = 0 ] || { for f in j0 j1; do tail -n 3 "$T/$f"; done; }; cd /; case "$T" in /tmp/wf-rollback-*) rm -r -f -- "$T";; esac; echo "rollback checks $N failed $F"; [ $F = 0 ]
