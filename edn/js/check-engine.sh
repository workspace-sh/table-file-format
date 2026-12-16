#!/bin/sh
# Stops an app's build when the engine it would carry was built from other
# Rust sources than these. build-apple.sh and build-android.sh make engines
# that aren't committed, so a pull brings new sources and leaves the old engine
# where it was: the app builds, and fails at the first thing the old one can't do.
# Run by the iOS and Mac apps' builds (WorkspaceEdn.podspec) and the Android
# apps' (android/build.gradle).
#
#   check-engine.sh <the engine's stamp> <the script that builds it>
set -eu
here="$(cd -P "$(dirname "$0")" && pwd)"
# Nothing to compare with outside a checkout of the repository.
[ -d "$here/../crates" ] && git -C "$here" rev-parse --git-dir >/dev/null 2>&1 || exit 0
[ "$(cat "$here/$1" 2>/dev/null)" = "$(sh "$here/source-stamp.sh")" ] && exit 0
echo "error: the .table engine in this checkout was built from other Rust sources than the ones here. Build it again: (cd \"$here\" && $2)" >&2
exit 1
