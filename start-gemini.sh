#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ -z "${GEMINI_API_KEY:-}" ]]; then
  read -rsp 'Gemini API key (input hidden): ' GEMINI_API_KEY
  printf '\n'
fi
if [[ -z "$GEMINI_API_KEY" ]]; then
  printf 'A Gemini API key is required.\n' >&2
  exit 1
fi
export GEMINI_API_KEY
npm run build
exec .venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port "${HABITAT_GEMINI_PORT:-8001}"
