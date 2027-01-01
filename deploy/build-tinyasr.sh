#!/bin/sh
# Compiles TinyASR's native library (Apache-2.0): build-tinyasr.sh <commit> <folder for libtinyasr.so>
# Needs git and Rust. Fetches only the source: the repository also holds over a gigabyte of models.
set -eu
work=$(mktemp -d)
git clone -q --filter=blob:none --no-checkout https://github.com/dkaraush/tinyasr "$work"
git -C "$work" sparse-checkout set --no-cone /src/ /Cargo.toml /Cargo.lock
git -C "$work" checkout -q "$1"
(cd "$work" && cargo rustc --release --features c-api --crate-type cdylib)
mkdir -p "$2"
cp "$work/target/release/libtinyasr.so" "$2/"
rm -rf "$work"
