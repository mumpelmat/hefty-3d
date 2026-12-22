#!/usr/bin/env bash
#
# Compile the desktop app for macOS and Windows on GitHub, and download the
# result, for any version:
#
#   scripts/build-on-github.sh [--version X.Y.Z] [--mac-only | --windows-only]
#
#   --version X.Y.Z  the version the app and its installers carry
#                    (default: shells/tauri/src-tauri/tauri.conf.json's)
#
# It starts the "Build desktop" workflow (.github/workflows/build-desktop.yml)
# for the commit checked out here, waits for it (about 20–40 minutes), and
# puts the files into dist/desktop/v<version>/:
#
#   Hefty-<version>-macos-universal.dmg        the Mac installer
#   Hefty-<version>-macos-universal.app.zip    the app itself, zipped
#   Hefty-<version>-windows-x64-setup.exe      the Windows installer
#
# Nothing compiles on this machine. Needed once: the GitHub CLI, signed in
# (`brew install gh`, `gh auth login`), and the workflow file on the
# repository's default branch (GitHub only offers a workflow to start from
# there). For each build the commit must be pushed: the script checks and
# says so. Uncommitted changes here are not part of the build.
#
# The apps carry no developer signature: a Mac asks to allow the first open in
# System Settings ▸ Privacy & Security, on Windows SmartScreen asks once
# (More info ▸ Run anyway).
#
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"

VERSION=""
MAC=true
WINDOWS=true
while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="${2:?--version needs a value, e.g. 1.6.0}"; shift 2 ;;
    --version=*) VERSION="${1#--version=}"; shift ;;
    --mac-only) WINDOWS=false; shift ;;
    --windows-only) MAC=false; shift ;;
    -h|--help) sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "build-on-github: unknown argument '$1' (see --help)" >&2; exit 2 ;;
  esac
done
if [ -z "$VERSION" ]; then
  VERSION="$(node -p "require('./shells/tauri/src-tauri/tauri.conf.json').version")"
fi
VERSION="${VERSION#v}"
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "build-on-github: '$VERSION' is not a version like 1.6.0" >&2
  exit 2
fi

command -v gh >/dev/null 2>&1 || { echo "build-on-github: install the GitHub CLI (brew install gh) and run 'gh auth login'." >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "build-on-github: sign in first: gh auth login" >&2; exit 1; }

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }

sha="$(git rev-parse HEAD)"
branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$branch" = HEAD ]; then
  echo "build-on-github: check out a branch (not a detached commit) first." >&2
  exit 1
fi
if ! git diff --quiet HEAD -- || [ -n "$(git ls-files --others --exclude-standard | head -n 1)" ]; then
  echo "build-on-github: note: GitHub builds commit ${sha:0:10}; uncommitted changes here are not in the build." >&2
fi
git fetch --quiet origin "$branch" 2>/dev/null || true
if ! git merge-base --is-ancestor "$sha" "origin/$branch" 2>/dev/null; then
  echo "build-on-github: commit ${sha:0:10} is not on GitHub yet. Push it first: git push origin $branch" >&2
  exit 1
fi
if ! gh workflow view build-desktop.yml >/dev/null 2>&1; then
  echo "build-on-github: GitHub does not know the 'Build desktop' workflow yet. Push .github/workflows/build-desktop.yml to the default branch first." >&2
  exit 1
fi

say "Starting the build on GitHub (v$VERSION, ${sha:0:10} on $branch)"
started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
gh workflow run build-desktop.yml --ref "$branch" \
  -f version="$VERSION" -f sha="$sha" -f macos="$MAC" -f windows="$WINDOWS"

# The run shows up a few seconds after it is started.
run=""
for _ in $(seq 1 30); do
  run="$(gh run list --workflow build-desktop.yml --event workflow_dispatch --limit 10 \
    --json databaseId,createdAt --jq "[.[] | select(.createdAt >= \"$started\")] | last | .databaseId // empty")"
  [ -n "$run" ] && break
  sleep 4
done
[ -n "$run" ] || { echo "build-on-github: the run did not show up; look at the repository's Actions tab." >&2; exit 1; }
echo "Follow it here: $(gh run view "$run" --json url --jq .url)"

say "Waiting for the build (checks every minute)"
status=0
gh run watch "$run" --exit-status --interval 60 >/dev/null || status=$?

OUT="$ROOT/dist/desktop/v$VERSION"
mkdir -p "$OUT"
say "Downloading into $OUT"
tmp="$(mktemp -d)"
got=0
for name in "hew-macos-$VERSION" "hew-windows-$VERSION"; do
  if gh run download "$run" --name "$name" --dir "$tmp/$name" 2>/dev/null; then
    cp "$tmp/$name"/* "$OUT"/
    got=$((got + 1))
  fi
done
rm -rf "$tmp"
ls -lh "$OUT"

if [ "$status" -ne 0 ]; then
  echo
  echo "build-on-github: the build failed on GitHub (what built is downloaded above)." >&2
  echo "  Its log: gh run view $run --log-failed" >&2
  exit 1
fi
[ "$got" -gt 0 ] || { echo "build-on-github: the run finished but left no files." >&2; exit 1; }
say "Done: $OUT"
