# Sourced by the others: sets $n to a Node.js that can run the chat runner (20 or newer), or to nothing.
# The environment's own first, then the one install.sh put beside the runner.
d="$HOME/.local/share/mango/chat"
n=
for c in node "$d/node/bin/node"; do
  v=$("$c" --version 2>/dev/null) || continue
  v=${v#v}
  if [ "${v%%.*}" -ge 20 ] 2>/dev/null; then n=$c; break; fi
done
