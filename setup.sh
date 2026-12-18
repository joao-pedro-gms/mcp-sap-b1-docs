#!/usr/bin/env bash
# Fetch the SAP Business One documentation sources (git submodules, shallow).
set -euo pipefail
cd "$(dirname "$0")"
git submodule sync --recursive
git submodule update --init --depth 1
git submodule status
