#!/bin/bash
# Puts together what is needed to type check, build, play and picture the game on a machine where npm and pip are
# refused. Run once: bash workshop/setup.sh   (the repository must be at /home/claude/revere-street-drive)
set -e
here="$(cd "$(dirname "$0")" && pwd)"
deps=/home/claude/deps
mkdir -p $deps/node_modules/@types $deps/shots $deps/out /home/claude/wt
cp "$here"/*.py "$here"/*.sh "$here"/*.mjs "$here"/*.md $deps/
cd $deps/node_modules
for m in esbuild @esbuild ws; do ln -sfn /opt/npm-tools/node_modules/$m $m; done
cp -r "$here"/stubs/* .
if [ ! -d three ]; then
  t=$(mktemp -d); git clone -q --depth 1 -b r172 https://github.com/mrdoob/three.js $t/three
  mkdir three; cp -r $t/three/{build,examples,src,package.json,LICENSE} three/; rm -rf $t
fi
if [ ! -d @types/three ]; then
  t=$(mktemp -d); git -C $t init -q; git -C $t fetch -q --depth 1 https://github.com/three-types/three-ts-types 5bd80113b9b370789c0bf2e8d32c9f43f95f784d
  git -C $t checkout -q FETCH_HEAD; cp -r $t/types/three @types/three; rm -rf $t
fi
cd /home/claude/revere-street-drive
[ -e node_modules ] || ln -s $deps/node_modules node_modules
grep -qx node_modules .git/info/exclude || echo node_modules >> .git/info/exclude
npx tsc --noEmit && node $deps/build.mjs . && echo "ready"
