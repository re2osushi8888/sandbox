// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "PhotoApp",
  platforms: [
    .macOS(.v14)
  ],
  products: [
    .executable(name: "PhotoApp", targets: ["PhotoApp"])
  ],
  targets: [
    .target(
      name: "PhotoAppCore"
    ),
    .executableTarget(
      name: "PhotoApp",
      dependencies: ["PhotoAppCore"]
    ),
    .testTarget(
      name: "PhotoAppCoreTests",
      dependencies: ["PhotoAppCore"]
    ),
  ],
  swiftLanguageModes: [.v6]
)
