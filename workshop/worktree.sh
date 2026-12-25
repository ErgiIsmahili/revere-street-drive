#!/bin/bash
# worktree.sh <name>: makes /home/claude/wt/<name> on branch mp/<name> from feat/multiplayer
set -e
cd /home/claude/revere-street-drive
git worktree add -q -b "mp/$1" "/home/claude/wt/$1" feat/multiplayer
ln -s /home/claude/deps/node_modules "/home/claude/wt/$1/node_modules"
mkdir -p "/home/claude/wt/$1/.scratch"
echo "/home/claude/wt/$1"
