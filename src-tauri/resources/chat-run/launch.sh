# The program of a chat's detached run (`mango-run start`). $1 = the runner's hash.
[ -n "$n" ] && [ -f "$d/runner-$1.mjs" ] || { echo "Mango: the chat runner is not in this environment." >&2; exit 1; }
exec "$n" "$d/runner-$1.mjs"
