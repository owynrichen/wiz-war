#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
node scripts/check-scene-catalogs.js
