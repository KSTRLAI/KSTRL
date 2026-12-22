#!/bin/sh
# Kestrel CLI installer for macOS and Linux:  curl -fsSL https://github.com/KSTRLAI/KSTRL/releases/latest/download/install.sh | sh
# Puts the kestrel command (and cmdr, its name while the app was called Command) in ~/.local/bin. Uses your Node.js (18+) if you have it, otherwise downloads a private copy
# from nodejs.org into ~/.kestrel/node and checks its SHA-256 first.
set -e
BASE="${KESTREL_BASE:-https://github.com/KSTRLAI/KSTRL/releases/latest/download}"
ROOT="$HOME/.kestrel"
BIN="$HOME/.local/bin"
mkdir -p "$ROOT/cli" "$BIN"
printf '\n  \033[38;2;74;128;255mInstalling Kestrel CLI...\033[0m\n'

curl -fsSL "$BASE/kestrel.cjs" -o "$ROOT/cli/kestrel.cjs"
VER=$(curl -fsSL "$BASE/latest-mac.yml" 2>/dev/null | sed -n 's/^version: //p' | head -1)
[ -n "$VER" ] || VER=$(curl -fsSL "$BASE/latest.yml" | sed -n 's/^version: //p' | head -1)

NODE=""
if command -v node >/dev/null 2>&1; then
  MAJ=$(node -v | sed 's/^v//; s/\..*//')
  if [ "$MAJ" -ge 18 ] 2>/dev/null; then NODE=$(command -v node); fi
fi
if [ -z "$NODE" ]; then
  NV=22.20.0
  case "$(uname -s)" in Darwin) OS=darwin ;; Linux) OS=linux ;; *) echo "Unsupported system: $(uname -s)"; exit 1 ;; esac
  case "$(uname -m)" in x86_64|amd64) ARCH=x64 ;; arm64|aarch64) ARCH=arm64 ;; *) echo "Unsupported CPU: $(uname -m)"; exit 1 ;; esac
  NAME="node-v$NV-$OS-$ARCH"
  if [ ! -x "$ROOT/node/bin/node" ]; then
    echo "  Downloading Node.js for Kestrel (about 50 MB)..."
    TMP=$(mktemp -d)
    curl -fsSL "https://nodejs.org/dist/v$NV/$NAME.tar.gz" -o "$TMP/node.tgz"
    WANT=$(curl -fsSL "https://nodejs.org/dist/v$NV/SHASUMS256.txt" | grep " $NAME.tar.gz\$" | cut -d' ' -f1)
    GOT=$( (sha256sum "$TMP/node.tgz" 2>/dev/null || shasum -a 256 "$TMP/node.tgz") | cut -d' ' -f1)
    if [ -z "$WANT" ] || [ "$WANT" != "$GOT" ]; then echo "  The Node.js download didn't match its published checksum, so it wasn't used."; exit 1; fi
    tar -xzf "$TMP/node.tgz" -C "$TMP"
    rm -rf "$ROOT/node"
    mv "$TMP/$NAME" "$ROOT/node"
    rm -rf "$TMP"
  fi
  NODE="$ROOT/node/bin/node"
fi

# kestrel, and cmdr (its name while the app was called Command). Not `command`: that's built into the shell.
for n in cmdr kestrel; do
cat > "$BIN/$n" <<SCRIPT
#!/bin/sh
KESTREL_VERSION='$VER' exec "$NODE" "$ROOT/cli/kestrel.cjs" "\$@"
SCRIPT
chmod +x "$BIN/$n"
done

case ":$PATH:" in
  *":$BIN:"*) ;;
  *)
    PROFILE="$HOME/.profile"; [ "$(uname -s)" = Darwin ] && PROFILE="$HOME/.zprofile"
    grep -q '.local/bin' "$PROFILE" 2>/dev/null || printf '\n# Added by the Kestrel CLI installer\nexport PATH="$HOME/.local/bin:$PATH"\n' >> "$PROFILE"
    echo "  Added ~/.local/bin to your PATH in $(basename "$PROFILE") — open a new terminal." ;;
esac
printf '  \033[32mKestrel CLI %s is installed.\033[0m Open a project folder in a terminal and type: kestrel\n\n' "$VER"
