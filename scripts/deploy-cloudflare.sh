#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

RUNTIME_NODE="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin"
if [ -d "$RUNTIME_NODE" ]; then
  export PATH="$RUNTIME_NODE:$PATH"
fi

WORKER_NAME="${CLOUDFLARE_WORKER_NAME:-sbu-housing-map}"
DB_NAME="${CLOUDFLARE_D1_DATABASE_NAME:-sbu-housing-map-db}"
BUCKET_NAME="${CLOUDFLARE_R2_BUCKET_NAME:-bucket1}"
CONFIG_PATH="dist/server/wrangler.deploy.json"
SECRETS_DIR=".wrangler/deploy"
SECRETS_PATH=""
R2_ENABLED="1"

read_env_value() {
  local key="$1"
  local value
  value="$(printenv "$key" 2>/dev/null || true)"
  if [ -n "$value" ]; then
    printf '%s' "$value"
    return
  fi

  if [ -f ".env.local" ]; then
    value="$(grep -E "^${key}=" .env.local | tail -n 1 | sed "s/^${key}=//" || true)"
    value="${value%\"}"
    value="${value#\"}"
    printf '%s' "$value"
  fi
}

json_string() {
  node -e 'console.log(JSON.stringify(process.argv[1] ?? ""))' "$1"
}

echo "[deploy] Checking Cloudflare authentication"
WHOAMI_OUTPUT="$(npx wrangler whoami 2>&1 || true)"
if printf '%s\n' "$WHOAMI_OUTPUT" | grep -qi "not authenticated"; then
  cat <<'EOF'
[deploy] Wrangler is not authenticated.

Authenticate one of these ways, then rerun:

  1. Browser OAuth:
     npx wrangler login --browser=false

  2. API token:
     export CLOUDFLARE_API_TOKEN='your-token'

The token needs Workers deploy, D1 edit, and R2 bucket access.
EOF
  exit 1
fi

echo "[deploy] Building Worker output"
npm run build

echo "[deploy] Resolving D1 database: ${DB_NAME}"
D1_LIST_OUTPUT="$(npx wrangler d1 list --json 2>&1)" || {
  printf '%s\n' "$D1_LIST_OUTPUT" >&2
  exit 1
}
DB_ID="$(printf '%s\n' "$D1_LIST_OUTPUT" | node -e '
const fs = require("node:fs");
const name = process.argv[1];
const raw = fs.readFileSync(0, "utf8");
const parsed = JSON.parse(raw);
const list = Array.isArray(parsed) ? parsed : parsed.result ?? [];
const match = list.find((db) => db.name === name);
if (match) console.log(match.uuid ?? match.id ?? "");
' "$DB_NAME")"

if [ -z "$DB_ID" ]; then
  echo "[deploy] Creating D1 database: ${DB_NAME}"
  CREATE_OUTPUT="$(npx wrangler d1 create "$DB_NAME" --location enam)"
  DB_ID="$(printf '%s\n' "$CREATE_OUTPUT" | grep -Eo '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}' | tail -n 1)"
fi

if [ -z "$DB_ID" ]; then
  echo "[deploy] Could not determine D1 database id for ${DB_NAME}." >&2
  exit 1
fi

echo "[deploy] Ensuring R2 bucket: ${BUCKET_NAME}"
if ! R2_CREATE_OUTPUT="$(npx wrangler r2 bucket create "$BUCKET_NAME" --location enam 2>&1)"; then
  if printf '%s\n' "$R2_CREATE_OUTPUT" | grep -qiE "already exists|name.*taken"; then
    echo "[deploy] R2 bucket already exists: ${BUCKET_NAME}"
  elif printf '%s\n' "$R2_CREATE_OUTPUT" | grep -qiE "enable R2|code: 10042"; then
    echo "[deploy] R2 is not enabled on this Cloudflare account; deploying without photo uploads."
    R2_ENABLED="0"
  else
    printf '%s\n' "$R2_CREATE_OUTPUT" >&2
    exit 1
  fi
else
  printf '%s\n' "$R2_CREATE_OUTPUT"
fi

echo "[deploy] Writing deploy config"
CONFIG_PATH="$CONFIG_PATH" WORKER_NAME="$WORKER_NAME" DB_NAME="$DB_NAME" DB_ID="$DB_ID" BUCKET_NAME="$BUCKET_NAME" R2_ENABLED="$R2_ENABLED" node <<'EOF'
const fs = require("node:fs");
const { CONFIG_PATH, WORKER_NAME, DB_NAME, DB_ID, BUCKET_NAME, R2_ENABLED } = process.env;
const cfg = JSON.parse(fs.readFileSync("dist/server/wrangler.json", "utf8"));
cfg.name = WORKER_NAME;
cfg.topLevelName = WORKER_NAME;
cfg.d1_databases = [{
  binding: "DB",
  database_name: DB_NAME,
  database_id: DB_ID,
}];
cfg.r2_buckets = R2_ENABLED === "1"
  ? [{
      binding: "PHOTOS",
      bucket_name: BUCKET_NAME,
    }]
  : [];
cfg.vars = {
  OPENROUTER_MODEL: process.env.OPENROUTER_MODEL || "google/gemini-2.5-flash",
  OPENAI_MODEL: process.env.OPENAI_MODEL || "gpt-4.1-mini",
  EXTRACTION_PROVIDER: process.env.EXTRACTION_PROVIDER || "auto",
};
fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(cfg, null, 2)}\n`);
EOF

echo "[deploy] Applying D1 schema"
STATEMENTS_DIR=".wrangler/deploy/migration-statements"
rm -rf "$STATEMENTS_DIR"
mkdir -p "$STATEMENTS_DIR"

for migration_file in drizzle/*.sql; do
  if [ ! -e "$migration_file" ]; then
    echo "[deploy] No D1 migration files found in drizzle/." >&2
    exit 1
  fi

  rm -rf "$STATEMENTS_DIR"
  mkdir -p "$STATEMENTS_DIR"

  MIGRATION_FILE="$migration_file" STATEMENTS_DIR="$STATEMENTS_DIR" node <<'EOF'
const fs = require("node:fs");
const path = require("node:path");

const migrationFile = process.env.MIGRATION_FILE;
const statementsDir = process.env.STATEMENTS_DIR;
const raw = fs.readFileSync(migrationFile, "utf8");
const statements = raw
  .split(/-->\s*statement-breakpoint/g)
  .map((statement) => statement.trim())
  .filter(Boolean)
  .map((statement) => statement
    .replace(/^CREATE TABLE\s+/i, "CREATE TABLE IF NOT EXISTS ")
    .replace(/^CREATE INDEX\s+/i, "CREATE INDEX IF NOT EXISTS "));

for (const [index, statement] of statements.entries()) {
  const filename = `${String(index + 1).padStart(3, "0")}.sql`;
  fs.writeFileSync(path.join(statementsDir, filename), `${statement}\n`);
}
EOF

  for statement_file in "$STATEMENTS_DIR"/*.sql; do
    if [ ! -e "$statement_file" ]; then
      echo "[deploy] No D1 migration statements found in ${migration_file}." >&2
      exit 1
    fi

    echo "[deploy] Applying D1 statement: $(basename "$migration_file") / $(basename "$statement_file")"
    SQL="$(< "$statement_file")"
    if ! EXEC_OUTPUT="$(npx wrangler d1 execute "$DB_NAME" --remote --command "$SQL" --config "$CONFIG_PATH" 2>&1)"; then
      if printf '%s\n' "$EXEC_OUTPUT" | grep -qi "duplicate column name"; then
        echo "[deploy] Column already exists; skipping duplicate column migration."
      else
        printf '%s\n' "$EXEC_OUTPUT" >&2
        exit 1
      fi
    else
      printf '%s\n' "$EXEC_OUTPUT"
    fi
  done
done

mkdir -p "$SECRETS_DIR"
SECRETS_PATH="$(mktemp "${SECRETS_DIR}/secrets.XXXXXX.env")"
trap 'if [ -n "$SECRETS_PATH" ]; then rm -f "$SECRETS_PATH"; fi' EXIT
: > "$SECRETS_PATH"

OPENROUTER_API_KEY="$(read_env_value OPENROUTER_API_KEY)"
OPENAI_API_KEY="$(read_env_value OPENAI_API_KEY)"

if [ -n "$OPENROUTER_API_KEY" ]; then
  printf 'OPENROUTER_API_KEY=%s\n' "$OPENROUTER_API_KEY" >> "$SECRETS_PATH"
fi
if [ -n "$OPENAI_API_KEY" ]; then
  printf 'OPENAI_API_KEY=%s\n' "$OPENAI_API_KEY" >> "$SECRETS_PATH"
fi

if [ -s "$SECRETS_PATH" ]; then
  echo "[deploy] Uploading model API secrets"
  npx wrangler secret bulk "$SECRETS_PATH" --config "$CONFIG_PATH"
else
  echo "[deploy] No model API secrets found; hosted extraction will use heuristics."
fi

echo "[deploy] Deploying Worker"
npx wrangler deploy --config "$CONFIG_PATH"
