#!/usr/bin/env bash
# iOS アプリをビルドする（署名なし）。Xcode がない環境では、その旨を表示して飛ばす。
set -euo pipefail
cd "$(dirname "$0")"

if ! xcodebuild -version >/dev/null 2>&1; then
  echo "警告: Xcode が使えないため、iOS アプリのビルドを飛ばしました" >&2
  exit 0
fi

xcodegen generate --quiet
xcodebuild build \
  -project PhotoApp.xcodeproj -scheme PhotoApp \
  -destination 'generic/platform=iOS' \
  -derivedDataPath ../build/DerivedData \
  CODE_SIGNING_ALLOWED=NO -quiet
