#!/usr/bin/env bash
# Optical music recognition: PDF/image -> MusicXML via Audiveris (CLI, no GUI).
#
#   scripts/omr.sh assets/songs/<song>/source.pdf
#
# Writes <song>/omr/ (Audiveris book + logs), <song>/parsed.musicxml,
# <song>/pages/*.png and <song>/layout.json (measure boxes for Score Check).
# Audiveris: https://github.com/Audiveris/audiveris (AGPL). Install the macOS .dmg from its
# releases into ~/Applications or /Applications, or set AUDIVERIS=/path/to/Audiveris.
set -euo pipefail

src="${1:?usage: scripts/omr.sh <path/to/source.pdf>}"
[[ -f "$src" ]] || { echo "No such file: $src" >&2; exit 1; }

bin="${AUDIVERIS:-}"
for c in "$HOME/Applications/Audiveris.app/Contents/MacOS/Audiveris" "/Applications/Audiveris.app/Contents/MacOS/Audiveris"; do
  [[ -z "$bin" && -x "$c" ]] && bin="$c"
done
[[ -n "$bin" ]] || { echo "Audiveris not found. Install it or set AUDIVERIS." >&2; exit 1; }

dir="$(cd "$(dirname "$src")" && pwd)"
out="$dir/omr"
rm -rf "$out" && mkdir -p "$out"

echo "Running Audiveris on $src ..."
"$bin" -batch -transcribe -export -output "$out" -- "$src" 2>&1 | tee "$out/audiveris.log" | grep -E "WARN|ERROR|Exporting|exported" || true

base="$(basename "${src%.*}")"
mxl="$(find "$out" -name "*.mxl" -o -name "*.musicxml" -o -name "*.xml" | grep -v "\.omr" | head -1)"
[[ -n "$mxl" ]] || { echo "Audiveris produced no MusicXML; see $out/audiveris.log" >&2; exit 1; }
# Keep the uncompressed MusicXML (the app and git diffs both read it directly).
if [[ "$mxl" == *.mxl ]]; then
  root="$(unzip -p "$mxl" META-INF/container.xml | grep -o 'full-path="[^"]*"' | head -1 | cut -d'"' -f2)"
  unzip -p "$mxl" "$root" > "$dir/parsed.musicxml"
else
  cp "$mxl" "$dir/parsed.musicxml"
fi
echo "Wrote $dir/parsed.musicxml (from $(basename "$mxl"))"

# Page images and measure boxes for Score Check.
book="$(find "$out" -name "*.omr" | head -1)"
python3 -I "$(dirname "$0")/omr-layout.py" "$book" "$dir"
[[ "$(find "$out" -name "$base*.mxl" | wc -l)" -gt 1 ]] && echo "Note: several movements exported; check $out" || true
