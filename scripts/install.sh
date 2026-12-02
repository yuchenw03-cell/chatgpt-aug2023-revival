#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
command -v node >/dev/null 2>&1 || { echo 'Install Node.js 24 LTS first.'; exit 1; }
node -e 'if(Number(process.versions.node.split(".")[0])<24)process.exit(1)' || { echo 'Node.js 24 or newer is required.'; exit 1; }
npm ci --ignore-scripts --no-fund
if [ ! -f .env ]; then cp .env.example .env; chmod 600 .env; fi
npm run build
echo 'Installed. Configure the server .env, then run npm start. The UI also runs without a key; live chat does not.'
