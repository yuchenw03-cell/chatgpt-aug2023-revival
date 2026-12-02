#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(uname -s)" == Darwin ]]; then
  command -v brew >/dev/null || { echo 'Install Homebrew first: https://brew.sh'; exit 1; }
  command -v colima >/dev/null && command -v docker >/dev/null || brew install colima docker
  colima start --profile july2023-revival --cpu 2 --memory 2 --disk 12 --vm-type vz --mount none --activate=false --dns 1.1.1.1 --dns 8.8.8.8
  # Some minimal Colima images have a dangling systemd-resolved link.
  colima ssh --profile july2023-revival -- sudo sh -c 'if [ ! -e /etc/resolv.conf ]; then rm -f /etc/resolv.conf; printf "nameserver 1.1.1.1\nnameserver 8.8.8.8\n" > /etc/resolv.conf; fi'
  context=colima-july2023-revival
else
  command -v docker >/dev/null || { echo 'Install Docker Engine: https://docs.docker.com/engine/install/'; exit 1; }
  context="${DOCKER_CONTEXT:-default}"
fi
docker --context "$context" build --tag july2023-python:1 sandbox
printf '\nSet these SERVER .env variables, then restart npm start:\nCODE_EXECUTOR=docker\nDOCKER_CONTEXT=%s\nDOCKER_SANDBOX_IMAGE=july2023-python:1\nMODEL_CODE=<your function-calling model>\n' "$context"
