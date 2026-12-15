#!/usr/bin/env bash
# Fork CI only: when upstream's pinned Ubuntu mirror is unreachable, point the Linux native
# toolchain image at the Azure archive in the checked-out tree (never committed).
# Why: native/wayland-clipboard/Dockerfile hardcodes mirrors.mit.edu with 2 short retries; on
# 2026-12-15 it refused connections and failed the linux-x64 package (run 49527367495).
set -euo pipefail

file=native/wayland-clipboard/Dockerfile
primary=http://mirrors.mit.edu/ubuntu/dists/focal/InRelease
fallback=http://azure.archive.ubuntu.com

if curl -fsS -m 15 --retry 2 -o /dev/null "$primary"; then
  echo "ubuntu mirror: mirrors.mit.edu reachable, Dockerfile unchanged"
  exit 0
fi
grep -q 'mirrors\.mit\.edu' "$file" || {
  echo "::error::$file no longer names mirrors.mit.edu; update this fork step"
  exit 1
}
sed -i -e "s#http://mirrors\.mit\.edu/ubuntu-ports#http://ports.ubuntu.com/ubuntu-ports#g" \
  -e "s#http://mirrors\.mit\.edu/ubuntu#$fallback/ubuntu#g" "$file"
echo "::warning::mirrors.mit.edu unreachable: $file uses $fallback for this build"
