#!/bin/bash
set -uo pipefail
cd "$(dirname "$0")"
printf '\nMAPS - PREPARE VERIFIED VIEWER LIST\n\n'
python3 prepare_verified_recipients.py --prepare
status=$?
if [ "$status" -eq 0 ]; then
  printf '\nSUCCESS: review the private viewer manifest, then run the Apps Script preview.\n'
else
  printf '\nSTOPPED: no sharing changes occurred.\n'
fi
printf '\nPress Return to close.\n'
read -r _ || true
exit "$status"
