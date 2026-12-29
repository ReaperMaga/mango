# Node.js for the chat runner alone, in its own folder, when the environment has none that will do: the official
# build, checked against the sum here. Nothing else in the environment sees it. Change the version and both sums together.
[ -z "$n" ] || { echo ok; exit 0; }
version=v24.24.0
case "$(uname -m)" in
  x86_64|amd64) arch=x64 sum=dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937 ;;
  aarch64|arm64) arch=arm64 sum=b6f6681e3560e4d61ffbcd6686e25640624276f4b6b28015647bbeee0fb9a5a8 ;;
  *) echo "Mango: nodejs.org has no build of Node.js for $(uname -m)." >&2; exit 1 ;;
esac
name="node-$version-linux-$arch"
url="https://nodejs.org/dist/$version/$name.tar.gz"
mkdir -p "$d" && chmod 700 "$d" || exit 1
t=$(mktemp -d "$d/.node-XXXXXX") || exit 1
trap 'rm -rf "$t"' EXIT
if command -v curl >/dev/null 2>&1; then curl -fsSL "$url" -o "$t/node.tar.gz"; else wget -qO "$t/node.tar.gz" "$url"; fi ||
  { echo "Mango: Node.js could not be downloaded from nodejs.org." >&2; exit 1; }
echo "$sum  $t/node.tar.gz" | sha256sum -c - >/dev/null 2>&1 || { echo "Mango: the downloaded Node.js does not match its checksum." >&2; exit 1; }
tar -xzf "$t/node.tar.gz" -C "$t" "$name/bin/node" || exit 1
"$t/$name/bin/node" --version >/dev/null 2>&1 || { echo "Mango: Node.js does not run in this environment." >&2; exit 1; }
rm -rf "$d/node" && mv "$t/$name" "$d/node" || exit 1
echo ok
