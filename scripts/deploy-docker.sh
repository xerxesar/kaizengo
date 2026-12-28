#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 2 ]]; then
  echo "usage: $0 <user@host> <remote-dir>" >&2
  echo "example: $0 deploy@example.com /opt/kaizengo" >&2
  exit 2
fi

TARGET=$1
REMOTE_DIR=${2%/}
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

#make release

STAGE=$(mktemp -d "${TMPDIR:-/tmp}/kaizengo-deploy.XXXXXX")
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/bin/release"
cp docker-compose.yml Dockerfile.release .dockerignore "$STAGE/"
cp -R bin/release/current "$STAGE/bin/release/current"

ssh "$TARGET" "mkdir -p '$REMOTE_DIR/bin/release/current'"

rsync -avz "$STAGE/docker-compose.yml" "$STAGE/Dockerfile.release" "$STAGE/.dockerignore" \
  "$TARGET:$REMOTE_DIR/"
rsync -avz --delete --exclude '.env' --exclude '.kaizengo/' \
  "$STAGE/bin/release/current/" "$TARGET:$REMOTE_DIR/bin/release/current/"

ssh "$TARGET" "cd '$REMOTE_DIR' && docker compose --profile release up -d --build"
