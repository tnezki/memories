#!/bin/bash
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE" || exit 1
printf '\nMAPS STUDENT PAGES - LOCAL FOLDER SETUP\n\n'
/usr/bin/env python3 "$HERE/initialize_student_folders.py" --apply
status=$?
printf '\n'
if [ "$status" -eq 0 ]; then
  printf 'SUCCESS: folder setup verified.\n'
else
  printf 'FOLDER SETUP STOPPED (exit %s). Review the error above.\n' "$status"
fi
printf '\nPress Return to close this window.\n'
read -r _answer
exit "$status"
