#!/usr/bin/env bash
# Builds the live demo of the website (prompt 011): ed-core → WebAssembly → site/demo/pkg.
# Needs the wasm32 target (`rustup target add wasm32-unknown-unknown`) and wasm-bindgen-cli in the
# version of src-tauri/wasm/Cargo.lock (`cargo install wasm-bindgen-cli --version <v>`).
# CI does the same in .github/workflows/site-demo.yml.
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build --release --locked --target wasm32-unknown-unknown --manifest-path src-tauri/wasm/Cargo.toml
wasm-bindgen --target web --no-typescript --out-dir site/demo/pkg \
  src-tauri/wasm/target/wasm32-unknown-unknown/release/ed_wasm.wasm
# wasm-opt (binaryen) makes the file a third smaller (prompt 041). In CI it has to be there
# (scripts/install-wasm-opt.sh): what is committed and what goes into the npm package is the
# optimised file. Locally it stays optional.
if command -v wasm-opt >/dev/null; then
  wasm-opt -Os --enable-bulk-memory --enable-nontrapping-float-to-int -o site/demo/pkg/ed_wasm_bg.wasm site/demo/pkg/ed_wasm_bg.wasm
elif [ -n "${CI:-}" ]; then
  echo "::error::wasm-opt is missing – run scripts/install-wasm-opt.sh before scripts/site-demo.sh"
  exit 1
else
  echo "wasm-opt not found: the file stays unoptimised (fine for a local try)"
fi
ls -l site/demo/pkg
