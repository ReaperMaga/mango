# What is missing to run chats here. $1 = the runner's hash.
if [ -n "$n" ]; then echo "node=yes"; else echo "node=no"; fi
if [ -f "$d/runner-$1.mjs" ]; then touch "$d/runner-$1.mjs"; echo "runner=yes"; else echo "runner=no"; fi
