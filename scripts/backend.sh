#!/usr/bin/env bash
# Starts a fresh local backend and waits until it answers.
set -e
cd "$(dirname "$0")/.."
if [ -f .tinbase/pid ]; then kill "$(cat .tinbase/pid)" 2>/dev/null || true; sleep 1; fi
rm -rf .tinbase && mkdir -p .tinbase
nohup npx tinbase start --engine wasm > .tinbase/log 2>&1 &
for _ in $(seq 60); do curl -fs http://127.0.0.1:54321/auth/v1/health >/dev/null 2>&1 && break; sleep 1; done
fuser 54321/tcp 2>/dev/null | tr -d ' ' > .tinbase/pid || true
grep -E "applied|error|fail" .tinbase/log || true
