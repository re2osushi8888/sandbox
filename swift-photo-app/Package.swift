// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "PhotoApp",
  defaultLocalization: "ja",
  platforms: [
    .iOS(.v18),
    // 画面とロジックを Xcode なしでもビルド・テストできるように macOS も対象にする。
    .macOS(.v15),
  ],
  products: [
    .library(name: "PhotoAppUI", targets: ["PhotoAppUI"])
  ],
  targets: [
    .target(name: "PhotoAppCore"),
    .target(
      name: "PhotoAppUI",
      dependencies: ["PhotoAppCore"],
      resources: [.process("Resources")]
    ),
    .testTarget(name: "PhotoAppCoreTests", dependencies: ["PhotoAppCore"]),
    .testTarget(name: "PhotoAppUITests", dependencies: ["PhotoAppUI"]),
  ],
  swiftLanguageModes: [.v6]
)
