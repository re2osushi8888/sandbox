#!/usr/bin/env bash
# リリースビルドを行い、カメラ権限を要求できる PhotoApp.app を build/ に組み立てる。
set -euo pipefail

cd "$(dirname "$0")/.."

swift build -c release
BIN_DIR="$(swift build -c release --show-bin-path)"

APP="build/PhotoApp.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS"
cp "$BIN_DIR/PhotoApp" "$APP/Contents/MacOS/PhotoApp"
cp Info.plist "$APP/Contents/Info.plist"
codesign --force --sign - "$APP"

echo "built: $APP"
