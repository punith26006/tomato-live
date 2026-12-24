#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
export TOMATO_ENV_FILE="${TOMATO_ENV_FILE:-.env.production}"

compose() {
  docker compose --env-file "$TOMATO_ENV_FILE" -f docker-compose.prod.yml "$@"
}

health() {
  local url=${TOMATO_URL:?Set TOMATO_URL to the deployment origin}
  for _ in {1..30}; do
    if curl --fail --silent --max-time 3 -o /dev/null "${url%/}/health/ready"; then
      printf '%s\n' 'API and worker ready'
      return 0
    fi
    sleep 2
  done
  printf '%s\n' 'Readiness did not recover' >&2
  return 1
}

permcheck() {
  [[ -f "$TOMATO_ENV_FILE" ]]
  local mode
  mode=$(stat -c '%a' -- "$TOMATO_ENV_FILE")
  if (( 8#$mode & 077 )); then
    printf '%s\n' 'Restrict the environment file to its owner (chmod 600)' >&2
    return 1
  fi
}

validate() {
  permcheck
  compose config --quiet
  compose run -T --rm --no-deps --entrypoint node api -e '
    require("./dist/common").settings();
    require("./dist/common").dispatchOptions();
    require("./dist/ai-provider").aiConfig();
    console.log("Application environment validated");
  '
}

case "${1:-}" in
  validate) validate ;;
  up)
    permcheck
    compose config --quiet
    compose build --pull api migrate postgres redis proxy
    validate
    compose up -d --no-build
    health
    ;;
  health) health ;;
  backup)
    dest=${2:?Provide a new absolute backup file path}
    [[ "$dest" = /* && ! -e "$dest" && ! -L "$dest" ]]
    temporary=$(mktemp -- "${dest}.tmp.XXXXXX")
    trap 'rm -f -- "$temporary"' EXIT
    compose exec -T postgres pg_dump -U tomato -Fc tomato > "$temporary"
    compose exec -T postgres pg_restore --list < "$temporary" > /dev/null
    ln -- "$temporary" "$dest"
    printf '%s\n' 'Backup created and archive catalog validated'
    ;;
  restore-check)
    archive=${2:?Provide an absolute PostgreSQL custom archive path}
    [[ "$archive" = /* && -s "$archive" ]]
    testdb="tomato_restore_check_$$_${RANDOM}"
    compose exec -T postgres createdb -U tomato "$testdb"
    trap 'compose exec -T postgres dropdb -U tomato --if-exists "$testdb"' EXIT
    compose exec -T postgres pg_restore -U tomato --exit-on-error --single-transaction --no-owner --no-acl -d "$testdb" < "$archive"
    compose exec -T postgres psql -X -v ON_ERROR_STOP=1 -U tomato -d "$testdb" -Atc 'SELECT count(*) FROM "Order"'
    ;;
  rollback)
    : "${TOMATO_IMAGE_TAG:?Set TOMATO_IMAGE_TAG to the prior compatible local image tag}"
    validate
    compose up -d --no-build --no-deps --force-recreate api worker
    health
    ;;
  *)
    printf '%s\n' 'Usage: bash scripts/release.sh {validate|up|health|backup PATH|restore-check PATH|rollback}' >&2
    exit 2
    ;;
esac
