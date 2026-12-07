#!/usr/bin/env bash
# Starts Docker (if needed) and the local Supabase stack, then waits until
# Auth, REST and Storage answer. For cloud dev containers that restart.
set -euo pipefail
if ! docker ps >/dev/null 2>&1; then
  (dockerd >/tmp/dockerd.log 2>&1 &)
  for _ in $(seq 1 30); do docker ps >/dev/null 2>&1 && break; sleep 1; done
fi
# The DB container can take a while after a restart: retry start a few times.
for i in 1 2 3 4 5 6; do
  if npx supabase start >/tmp/supabase-start.log 2>&1; then break; fi
  [ "$i" = 6 ] && { cat /tmp/supabase-start.log >&2; exit 1; }
  sleep 10
done
for _ in $(seq 1 60); do
  a=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:54321/auth/v1/health || true)
  r=$(curl -s -o /dev/null -w "%{http_code}" -H "apikey: x" http://127.0.0.1:54321/rest/v1/ || true)
  s=$(curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:54321/storage/v1/status || true)
  if [ "$a" = 200 ] && [ "$r" = 200 ] && [ "$s" = 200 ]; then echo "supabase ready"; exit 0; fi
  sleep 3
done
echo "supabase not ready (auth=$a rest=$r storage=$s)" >&2; exit 1
