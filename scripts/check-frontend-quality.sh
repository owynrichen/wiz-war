#!/bin/sh
set -eu

cd "$(dirname "$0")/../frontend"
npm test
npm run coverage
npm run coverage:check
