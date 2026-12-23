#!/bin/bash
# look.sh name "query" [size]  one picture of the world, saved to shots/name.png
cd "$(dirname "$0")/.."; exec python3 tools/shot.py "http://localhost:8777/docs/index.html?$2" --size ${3:-1280x720} until:window.ready shot:shots/$1.png 'js:JSON.stringify([game.view.stats,window.settled,game.terrain.stats])'
