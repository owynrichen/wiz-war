#!/bin/sh
set -eu

cd "$(dirname "$0")/../backend"
npm test
npm run coverage
npm run coverage:check
