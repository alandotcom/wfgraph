#!/usr/bin/env bash
set -euo pipefail

pnpm install --frozen-lockfile

if [[ ! -f .env.local ]]; then
  (umask 077 && printf 'INTEGRATION_ENCRYPTION_KEY=%s\n' "$(openssl rand -hex 32)" > .env.local)
fi
