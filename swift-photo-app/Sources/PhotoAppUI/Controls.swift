import SwiftUI

/// アイコンの下に短いラベルを置いた、下の帯のボタン。
struct SheetButton: View {
  let title: String
  let systemImage: String
  /// 読み上げがラベルと違うときだけ指定する。
  var accessibilityLabel: String?
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      VStack(spacing: 5) {
        Image(systemName: systemImage)
          .font(.system(size: 20))
          .frame(height: 24)
        Text(title).font(.system(size: 12, weight: .medium))
      }
      .frame(width: 54, height: 56)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(accessibilityLabel ?? title)
  }
}

/// アシスト線を出すか隠すかの切り替え。
struct OutlineToggleButton: View {
  let isOn: Bool
  let label: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      Image(systemName: isOn ? "circle.dashed" : "circle.slash")
        .font(.system(size: 18, weight: .semibold))
        .foregroundStyle(isOn ? Theme.accent : Theme.line)
        .frame(width: 36, height: 36)
        .glassCapsule()
        .frame(width: 44, height: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
  }
}

/// 写真を明るく自然な色に整えるかどうかの切り替え。
struct ToneToggleButton: View {
  let isOn: Bool
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 5) {
        // 色だけでなく形でも、整えているかが分かるようにする。
        Image(systemName: isOn ? "checkmark" : "wand.and.sparkles")
          .frame(width: 18)
        Text("整える")
      }
      .font(.system(size: 14, weight: .semibold))
      .foregroundStyle(isOn ? Theme.accent : Theme.line)
      .padding(.horizontal, 12)
      .frame(height: 36)
      .glassCapsule()
      .frame(height: 44)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .fixedSize()
    .accessibilityHint("明るさと色を直します。元の写真は変わりません")
    .accessibilityAddTraits(isOn ? .isSelected : [])
  }
}
