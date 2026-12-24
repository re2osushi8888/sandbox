import SwiftUI

enum Theme {
  static let accent = Color(red: 0.92, green: 0.31, blue: 0.18)
  static let cream = Color(red: 0.96, green: 0.93, blue: 0.88)
  static let card = Color(red: 0.98, green: 0.955, blue: 0.93)
  static let ink = Color(red: 0.17, green: 0.10, blue: 0.07)
  static let night = Color(red: 0.11, green: 0.075, blue: 0.055)
  static let line = Color(red: 0.99, green: 0.96, blue: 0.90)
  static let sketch = Color(red: 0.76, green: 0.70, blue: 0.58)
}

extension View {
  /// カメラ映像の上に置く、半透明のカプセル型の背景。
  func glassCapsule() -> some View {
    background {
      Capsule()
        .fill(.ultraThinMaterial)
        .environment(\.colorScheme, .dark)
        .overlay(Capsule().strokeBorder(Theme.line.opacity(0.22)))
    }
  }
}

/// 画面下部の主要な操作に使う、横いっぱいのボタン。
struct PrimaryButtonStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 18, weight: .semibold))
      .foregroundStyle(.white)
      .frame(maxWidth: .infinity)
      .frame(height: 54)
      .background(Theme.accent, in: Capsule())
      .opacity(configuration.isPressed ? 0.8 : 1)
  }
}
