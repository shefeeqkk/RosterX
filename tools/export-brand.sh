#!/usr/bin/env bash
# Build the web and Android resources from the supplied SVG. Requires Inkscape 1.x and ImageMagick.
set -euo pipefail
cd "$(dirname "$0")/.."
web=web/assets
res=android/app/src/main/res
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export HOME="$tmp"
inkscape "$web/logo.svg" -w 2048 -o "$tmp/mark.png"

# Do not overwrite ic_rosterx_logo.png. The seasonal launchers share its original silhouette.
# Android tints only the alpha channel. Omit the dark backing to retain the calendar and wings.
sed '/<path fill="url(#g0)"/d; /stroke="#021550"/d; s/fill="url(#g[123])"/fill="black"/g' "$web/logo.svg" > "$tmp/themed.svg"
inkscape "$tmp/themed.svg" -w 2048 -o "$tmp/themed.png"

# Render the mark at $1 pixels, centered on a square $2 canvas with background $3.
icon() {
  convert "${5:-$tmp/mark.png}" -filter Lanczos -resize "$1" -gravity center \
    -background "$3" -extent "$2x$2" -depth 8 -strip -define png:exclude-chunks=date,time "$4"
}
icon 512 512 none "$web/logo.png"
icon 192 192 none "$web/logo-192.png"
icon 48 48 none "$web/favicon.png"
icon 144 180 white "$web/apple-touch-icon.png"
icon 410 512 white "$web/logo-maskable.png"

icon 256 256 none "$res/drawable/ic_rosterx_mark.png"
icon 96 96 none "$res/drawable/ic_rosterx_widget_logo.png"
# Keep extreme points within the 66/108 adaptive icon safe circle.
icon 268 432 none "$res/drawable/ic_rosterx_splash_logo.png"
icon 268 432 none "$res/drawable/ic_rosterx_monochrome.png" "$tmp/themed.png"
for pair in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  dir="$res/mipmap-${pair%:*}"
  size=${pair#*:}
  icon "$((size * 4 / 5))" "$size" white "$dir/ic_launcher.png"
  convert "$dir/ic_launcher.png" \( -size 768x768 xc:none -fill white \
    -draw 'circle 383.5,383.5 383.5,0' -resize "$size" \) -compose CopyOpacity -composite \
    -depth 8 -strip "$dir/ic_launcher_round.png"
done
