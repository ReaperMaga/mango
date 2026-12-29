# Put the runner here: $1 = its hash, stdin = its text. One file per version, so devices with different versions of
# Mango do not replace each other's; one that no device asked for in a month goes.
mkdir -p "$d" && chmod 700 "$d" || exit 1
cat >"$d/.runner-$$.tmp" && mv -f "$d/.runner-$$.tmp" "$d/runner-$1.mjs" || { rm -f "$d/.runner-$$.tmp"; exit 1; }
find "$d" -maxdepth 1 -name 'runner-*.mjs' -mtime +30 -exec rm -f {} + 2>/dev/null
echo ok
