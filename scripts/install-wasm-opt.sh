#!/usr/bin/env bash
# Installs wasm-opt (binaryen) in a fixed version on a Linux x86_64 runner (prompt 041): the
# archive is taken from the release page of binaryen and must have the checksum written here.
# Used by the workflows that build the WebAssembly engine (site-demo.yml, ci.yml, release.yml).
# To renew: take version and sha256 of `binaryen-<version>-x86_64-linux.tar.gz` from
# https://github.com/WebAssembly/binaryen/releases (docs/release.md, "Pinned tools").
set -euo pipefail
VERSION=version_130
SHA256=0a18362361ad05465118cd8eeb72edaeec89de6894bc283576ef4e07aa3babcc
dir="${RUNNER_TEMP:-/tmp}/binaryen"
mkdir -p "$dir"
archive="$dir/binaryen.tar.gz"
curl --fail --silent --show-error --location --retry 3 \
  --output "$archive" \
  "https://github.com/WebAssembly/binaryen/releases/download/${VERSION}/binaryen-${VERSION}-x86_64-linux.tar.gz"
echo "${SHA256}  ${archive}" | sha256sum --check --quiet
tar -xzf "$archive" -C "$dir" --strip-components=1
"$dir/bin/wasm-opt" --version
if [ -n "${GITHUB_PATH:-}" ]; then
  echo "$dir/bin" >> "$GITHUB_PATH"
fi
