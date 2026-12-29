# Take a chat's run for a device before it attaches: $1 = run id, $2 = the device, $3 = "yes" to take it whoever has it.
# Says `mine`; `held` while another device has it (it says so every 20 s) or has just read its end; or `gone`.
r="$HOME/.cache/mango/runs/$1"
[ -f "$r/out" ] && [ -f "$r/pid" ] || { echo gone; exit 0; }
age() { echo $(( $(date +%s) - $(stat -c %Y "$1" 2>/dev/null || echo 0) )); }
by=$(cat "$r/by" 2>/dev/null)
if [ "$3" != yes ] && [ -n "$by" ] && [ "$by" != "$2" ]; then
  if [ -e "$r/code" ] && [ ! -e "$r/keep" ]; then
    [ "$(age "$r/code")" -ge 600 ] || { echo held; exit 0; }
  elif [ "$(age "$r/held")" -lt 90 ]; then echo held; exit 0; fi
fi
# After a restart of the environment its process id may be another program's: following that would never end.
tr '\0' '\n' <"/proc/$(cat "$r/pid")/environ" 2>/dev/null | grep -qxF "MANGO_RUN=$1" || echo 4194304 >"$r/pid"
printf '%s\n' "$2" >"$r/by.tmp" && mv -f "$r/by.tmp" "$r/by" && : >"$r/held" || exit 1
touch "$r/alive"
echo mine
