#!/usr/bin/env bash
set -euo pipefail

ACTION="${1:-status}"
ARG2="${2:-}"

WORK_TREE="${AGENTIC_BRAIN_VAULT:-$HOME/Agentic-Brain}"
GIT_DIR_EXT="${AGENTIC_BRAIN_GIT_DIR:-$HOME/.agentic-brain-git}"

usage() {
  cat <<'EOF'
Usage: ./scripts/brain-snapshot.sh <init|status|diff|log|commit> [arg]

Environment variables:
  AGENTIC_BRAIN_VAULT    Vault work-tree path (default: ~/Agentic-Brain)
  AGENTIC_BRAIN_GIT_DIR  External Git metadata dir (default: ~/.agentic-brain-git)

Commands:
  init            Initialize external Git dir outside the vault with safe excludes
  status          Show short git status (default)
  diff            Show unstaged vault diff
  log [limit]     Show recent commits (default: 10)
  commit [msg]    Stage all vault changes and commit a snapshot
EOF
}

if [[ "$ACTION" == "-h" || "$ACTION" == "--help" ]]; then
  usage
  exit 0
fi

if [[ ! -d "$WORK_TREE" ]]; then
  echo "Error: Vault work-tree not found: $WORK_TREE" >&2
  exit 1
fi

if [[ -e "$WORK_TREE/.git" ]]; then
  echo "SAFETY STOP: .git detected inside vault ($WORK_TREE/.git). Remove it to avoid cloud-sync corruption." >&2
  exit 1
fi

case "$ACTION" in
  init)
    if [[ ! -d "$GIT_DIR_EXT" ]]; then
      git init --bare "$GIT_DIR_EXT"
    else
      echo "External git directory already exists: $GIT_DIR_EXT"
    fi

    git --git-dir="$GIT_DIR_EXT" config core.bare false
    git --git-dir="$GIT_DIR_EXT" config status.showUntrackedFiles all

    mkdir -p "$GIT_DIR_EXT/info"
    EXCLUDE_FILE="$GIT_DIR_EXT/info/exclude"
    if [[ ! -f "$EXCLUDE_FILE" ]] || ! grep -Fq ".obsidian/" "$EXCLUDE_FILE"; then
      cat >> "$EXCLUDE_FILE" <<'EOF'
# Agentic-Brain external git exclude
.obsidian/
*.tmp-*
desktop.ini
.DS_Store
Thumbs.db
EOF
    fi

    echo "External Git initialized at: $GIT_DIR_EXT (work-tree: $WORK_TREE)"
    ;;
  status|diff|log|commit)
    if [[ ! -d "$GIT_DIR_EXT" ]]; then
      echo "Error: External git directory not found: $GIT_DIR_EXT. Run './scripts/brain-snapshot.sh init' first." >&2
      exit 1
    fi

    case "$ACTION" in
      status)
        git --git-dir="$GIT_DIR_EXT" --work-tree="$WORK_TREE" status -sb
        ;;
      diff)
        git --git-dir="$GIT_DIR_EXT" --work-tree="$WORK_TREE" diff
        ;;
      log)
        LIMIT="${ARG2:-10}"
        git --git-dir="$GIT_DIR_EXT" --work-tree="$WORK_TREE" log -n "$LIMIT" --oneline --decorate
        ;;
      commit)
        git --git-dir="$GIT_DIR_EXT" --work-tree="$WORK_TREE" add -A
        if git --git-dir="$GIT_DIR_EXT" --work-tree="$WORK_TREE" diff --cached --quiet; then
          echo "No vault changes to commit."
          exit 0
        fi
        COMMIT_MSG="${ARG2:-chore: vault snapshot $(date '+%Y-%m-%d %H:%M')}"
        git --git-dir="$GIT_DIR_EXT" --work-tree="$WORK_TREE" commit -m "$COMMIT_MSG"
        ;;
    esac
    ;;
  *)
    echo "Error: Unknown action '$ACTION'." >&2
    usage >&2
    exit 1
    ;;
esac
