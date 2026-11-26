#!/bin/sh
set -eu

vendor_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
work_dir=$(mktemp -d)
trap 'rm -rf "$work_dir"' EXIT
test "$(zig version)" = "0.15.2"
test "$(bun --version)" = "1.3.2"

git clone --quiet --branch v0.4.0 --depth 1 https://github.com/coder/ghostty-web.git "$work_dir/src"
cd "$work_dir/src"
test "$(git rev-parse HEAD)" = "9e4e126d89ac3537d2b2ebec075849851566de9f"
git submodule update --init --depth 1 ghostty
test "$(git -C ghostty rev-parse HEAD)" = "5714ed07a1012573261b7b7e3ed2add9c1504496"
git -C ghostty apply "$work_dir/src/patches/ghostty-wasm-api.patch"
git -C ghostty apply "$vendor_dir/native.patch"
git apply "$vendor_dir/web.patch"
(cd ghostty && zig build lib-vt -Dtarget=wasm32-freestanding -Doptimize=ReleaseSmall)
cp ghostty/zig-out/bin/ghostty-vt.wasm .
bun install --frozen-lockfile
bun run build:lib
python3 "$vendor_dir/pack.py" "$work_dir/src"
