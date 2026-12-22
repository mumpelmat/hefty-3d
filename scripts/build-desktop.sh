#!/usr/bin/env bash
#
# Build the desktop app for macOS and Windows, repeatably, for any version.
#
#   scripts/build-desktop.sh [--version X.Y.Z] [--mac | --mac-native | --windows]
#
#   --version X.Y.Z  the version the app and its installers carry
#                    (default: shells/tauri/src-tauri/tauri.conf.json's)
#   --mac            macOS universal (Apple silicon + Intel): Hefty.app, .dmg
#   --mac-native     macOS for this Mac's chip only: faster, for testing
#   --windows        Windows x64 installer (.exe, NSIS)
#
# With no platform flag it builds for the machine it runs on. Everything
# lands in dist/desktop/v<version>/.
#
# The usual way to build is scripts/build-on-github.sh: it runs this
# script on GitHub's Mac and Windows machines (.github/workflows/
# build-desktop.yml) and downloads the result. Run it here directly to
# build on this machine instead: each platform builds on its own system
# (the Windows build on a Windows PC, in Git Bash; the MSVC toolchain and
# WebView2 SDK it links against exist only on Windows).
#
# The steps are the release workflow's (.github/workflows/release.yml
# "desktop" job) without its signing and upload: the production WASM
# kernel and app, the hew-cli sidecar, then the Tauri bundle through
# shells/tauri/scripts/tauri-policy.mjs (the supported way: it applies the
# build flavor and the content security policy). A production build: a set
# HEW_PREVIEW is refused, as the release refuses it.
#
# Signing. Without credentials the macOS app is ad-hoc signed (a downloaded
# copy is allowed once in System Settings ▸ Privacy & Security) and the
# Windows installer unsigned (SmartScreen asks once). To sign the Mac build,
# export APPLE_SIGNING_IDENTITY (and for notarization APPLE_ID,
# APPLE_PASSWORD, APPLE_TEAM_ID) before running; the Tauri CLI picks them up.
#
# Prerequisites: Node (.node-version), pnpm, rustup (the pinned toolchain
# installs itself), wasm-pack (scripts/install-wasm-pack.sh). On a Mac,
# Xcode's command line tools; on Windows, Visual Studio Build Tools with
# the C++ workload.
#
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"

# ── Arguments ───────────────────────────────────────────────────────────
VERSION=""
MAC=""
WINDOWS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="${2:?--version needs a value, e.g. 1.6.0}"; shift 2 ;;
    --version=*) VERSION="${1#--version=}"; shift ;;
    --mac) MAC=universal; shift ;;
    --mac-native) MAC=native; shift ;;
    --windows) WINDOWS=1; shift ;;
    -h|--help) sed -n '2,42p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "build-desktop: unknown argument '$1' (see --help)" >&2; exit 2 ;;
  esac
done

if [ -z "$VERSION" ]; then
  VERSION="$(node -p "require('./shells/tauri/src-tauri/tauri.conf.json').version")"
fi
VERSION="${VERSION#v}"
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "build-desktop: '$VERSION' is not a version like 1.6.0" >&2
  exit 2
fi
if [ -n "${HEW_PREVIEW:-}" ] && [ "${HEW_PREVIEW}" != 0 ]; then
  echo "build-desktop: HEW_PREVIEW is set; a desktop release is a production build. Unset it." >&2
  exit 2
fi
export HEW_PREVIEW=0
export HEW_RELEASE_VERSION="$VERSION"

OUT="$ROOT/dist/desktop/v$VERSION"
mkdir -p "$OUT"
TAURI_DIR="$ROOT/shells/tauri/src-tauri"
BUNDLE_CONF="$TAURI_DIR/target/build-desktop.conf.json"

case "$(uname -s)" in
  Darwin) HOST=mac ;;
  MINGW*|MSYS*|CYGWIN*) HOST=windows ;;
  *) HOST=other ;;
esac

if [ -z "$MAC" ] && [ "$WINDOWS" = 0 ]; then
  case "$HOST" in
    mac) MAC=universal ;;
    windows) WINDOWS=1 ;;
    *) echo "build-desktop: this script builds on macOS or Windows (Git Bash)." >&2; exit 2 ;;
  esac
fi
if [ -n "$MAC" ] && [ "$HOST" != mac ]; then
  echo "build-desktop: the macOS build needs a Mac." >&2; exit 2
fi
if [ "$WINDOWS" = 1 ] && [ "$HOST" != windows ]; then
  echo "build-desktop: the Windows build needs Windows: run this script there in Git Bash." >&2; exit 2
fi

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
need() { command -v "$1" >/dev/null 2>&1 || { echo "build-desktop: '$1' is missing. $2" >&2; exit 1; }; }

# [ -f ~/.cargo/env ] covers a shell that has not sourced rustup's env yet.
[ -f "$HOME/.cargo/env" ] && . "$HOME/.cargo/env"

prepare() {
  need node "Install Node $(cat .node-version)."
  need pnpm "Install pnpm (corepack enable)."
  need cargo "Install rustup from https://rustup.rs."
  need wasm-pack "Run scripts/install-wasm-pack.sh."
  say "Dependencies"
  pnpm install --frozen-lockfile
  # The bundle's version, as the release stamps it (release-version.json).
  mkdir -p "$(dirname "$BUNDLE_CONF")"
  printf '{"version": "%s"}\n' "$VERSION" >"$BUNDLE_CONF"
}

# ── macOS ───────────────────────────────────────────────────────────────
build_mac() {
  # Without an identity, sign ad hoc (`-`). Left unset, the Tauri CLI signs
  # nothing, and macOS calls a downloaded copy of that bundle damaged, with no
  # way to open it anyway.
  export APPLE_SIGNING_IDENTITY="${APPLE_SIGNING_IDENTITY:--}"
  local bin="$TAURI_DIR/binaries"
  mkdir -p "$bin"
  local target_args=()
  if [ "$MAC" = universal ]; then
    say "hew-cli sidecar (universal)"
    rustup target add x86_64-apple-darwin aarch64-apple-darwin
    cargo build --release -p hew-cli --target x86_64-apple-darwin
    cargo build --release -p hew-cli --target aarch64-apple-darwin
    cp target/x86_64-apple-darwin/release/hew-cli "$bin/hew-cli-x86_64-apple-darwin"
    cp target/aarch64-apple-darwin/release/hew-cli "$bin/hew-cli-aarch64-apple-darwin"
    lipo -create -output "$bin/hew-cli-universal-apple-darwin" \
      target/x86_64-apple-darwin/release/hew-cli target/aarch64-apple-darwin/release/hew-cli
    target_args=(--target universal-apple-darwin)
  else
    say "hew-cli sidecar"
    node shells/tauri/scripts/stage-cli-sidecar.mjs
  fi

  # macOS ships bash 3.2, where an empty array counts as unset under `set -u`.
  say "Hefty.app and .dmg ($MAC, v$VERSION)"
  (cd shells/tauri && node scripts/tauri-policy.mjs build ${target_args[@]+"${target_args[@]}"} --bundles app,dmg --config "$BUNDLE_CONF")

  local bundle_dir="$TAURI_DIR/target/release/bundle"
  [ "$MAC" = universal ] && bundle_dir="$TAURI_DIR/target/universal-apple-darwin/release/bundle"
  local arch="universal"
  [ "$MAC" = native ] && arch="$(uname -m)"
  local dmg
  dmg="$(ls -t "$bundle_dir"/dmg/*.dmg | head -n 1)"
  cp "$dmg" "$OUT/Hefty-$VERSION-macos-$arch.dmg"
  # The .app zipped as Finder would (keeps the signature and symlinks).
  ditto -c -k --keepParent "$bundle_dir/macos/Hefty.app" "$OUT/Hefty-$VERSION-macos-$arch.app.zip"
  echo "macOS: $OUT/Hefty-$VERSION-macos-$arch.dmg"
}

# ── Windows ─────────────────────────────────────────────────
build_windows() {
  say "hew-cli sidecar"
  node shells/tauri/scripts/stage-cli-sidecar.mjs
  say "Windows installer (v$VERSION)"
  (cd shells/tauri && node scripts/tauri-policy.mjs build --bundles nsis --config "$BUNDLE_CONF")
  local exe
  exe="$(ls -t "$TAURI_DIR"/target/release/bundle/nsis/*.exe | head -n 1)"
  cp "$exe" "$OUT/Hefty-$VERSION-windows-x64-setup.exe"
  echo "Windows: $OUT/Hefty-$VERSION-windows-x64-setup.exe"
}

# ── Run ─────────────────────────────────────────────────────────────────
prepare
[ -n "$MAC" ] && build_mac
[ "$WINDOWS" = 1 ] && build_windows

say "Done: $OUT"
ls -lh "$OUT"
