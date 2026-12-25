#!/bin/bash
# merge.sh <name>: merges mp/<name> into feat/multiplayer and lists conflicts
cd /home/claude/revere-street-drive
git merge --no-edit -q "mp/$1" -m "Merge mp/$1" > /tmp/merge.log 2>&1
code=$?
grep -E "CONFLICT|error|fatal" /tmp/merge.log
if [ $code = 0 ]; then echo "merged $1 cleanly"; npx tsc --noEmit | head -20; fi
exit 0
