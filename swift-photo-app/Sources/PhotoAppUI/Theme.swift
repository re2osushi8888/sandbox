import SwiftUI

/// 色の役割は docs/design.md にまとめている。
enum Theme {
  static let accent = Color(red: 0.95, green: 0.72, blue: 0.16)
  /// クリーム色の上で文字に使う、濃いマスタード。
  static let accentText = Color(red: 0.50, green: 0.34, blue: 0.0)
  static let cream = Color(red: 0.96, green: 0.93, blue: 0.88)
  static let card = Color(red: 0.98, green: 0.955, blue: 0.93)
  static let ink = Color(red: 0.17, green: 0.10, blue: 0.07)
  static let night = Color(red: 0.11, green: 0.075, blue: 0.055)
  static let line = Color(red: 0.99, green: 0.96, blue: 0.90)
  static let sketch = Color(red: 0.76, green: 0.70, blue: 0.58)
}

extension View {
  /// カメラ映像の上に置く、半透明のカプセル型の背景。
  /// ぼかし（Material）は映像が変わるたびに計算し直すので、ぼかさない塗りで代える。
  /// 白いお皿の上でも文字が読めるように、下地は暗めにする。
  func glassCapsule() -> some View {
    background {
      Capsule()
        .fill(Theme.night.opacity(0.55))
        .overlay(Capsule().fill(Theme.line.opacity(0.08)))
        .overlay(Capsule().strokeBorder(Theme.line.opacity(0.22)))
    }
  }
}

/// 画面下部の主要な操作に使う、横いっぱいのボタン。
struct PrimaryButtonStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 18, weight: .semibold))
      .foregroundStyle(Theme.ink)
      .frame(maxWidth: .infinity)
      .frame(height: 54)
      .background(Theme.accent, in: Capsule())
      .opacity(configuration.isPressed ? 0.8 : 1)
  }
}
