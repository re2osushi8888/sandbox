import PhotoAppCore
import SwiftUI

/// 料理のタイプを横にスワイプして選ぶダイヤル。中央に来たものが選ばれる。
/// 並びはデータから作るので、増えても場所は変わらない。
///
/// 倍率のピンチなどで親が描き直されても作り直さないように、`Equatable` にしている。
/// 比べるのは表示に関わる値だけで、`select` は無視する。呼ばれる時点の状態は呼び出し側が自分で読むこと。
struct PresetDial: View, Equatable {
  let presets: [CompositionPreset]
  let selected: CompositionPreset
  /// 選んだあとの構図を返す。撮影中などで受け付けなかったときは、元の構図が返る。
  let select: (CompositionPreset.ID) -> CompositionPreset.ID

  nonisolated static func == (lhs: PresetDial, rhs: PresetDial) -> Bool {
    lhs.selected == rhs.selected && lhs.presets == rhs.presets
  }

  @State private var centered: CompositionPreset.ID?
  private let itemWidth: CGFloat = 126

  var body: some View {
    GeometryReader { proxy in
      ScrollView(.horizontal) {
        HStack(spacing: 6) {
          ForEach(presets) { preset in
            Button {
              _ = select(preset.id)
            } label: {
              // 見た目は 38 のまま、押せる範囲を 44 にする。
              chip(preset).frame(height: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityAddTraits(preset == selected ? .isSelected : [])
            .accessibilityHint(preset.hint)
          }
        }
        .scrollTargetLayout()
      }
      .scrollIndicators(.hidden)
      .scrollTargetBehavior(.viewAligned)
      .contentMargins(.horizontal, max(0, (proxy.size.width - itemWidth) / 2), for: .scrollContent)
      .scrollPosition(id: $centered, anchor: .center)
    }
    .frame(height: 44)
    .onAppear { centered = selected.id }
    .onChange(of: centered) { _, id in
      guard let id, id != selected.id else { return }
      let accepted = select(id)
      // 選べなかったら、選んでいる構図を中央に戻す。
      if accepted != id { withAnimation(.snappy) { centered = accepted } }
    }
    .onChange(of: selected.id) { _, id in
      if id != centered { withAnimation(.snappy) { centered = id } }
    }
  }

  private func chip(_ preset: CompositionPreset) -> some View {
    let isSelected = preset == selected
    return HStack(spacing: 7) {
      PresetCover(preset: preset, fallback: Theme.line.opacity(0.2))
      Text(preset.name)
        .font(.system(size: 13, weight: isSelected ? .bold : .medium))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
    }
    .foregroundStyle(isSelected ? Theme.ink : Theme.line)
    .padding(.horizontal, 5)
    .frame(width: itemWidth, height: 38)
    .background(isSelected ? Theme.accent : Theme.night.opacity(0.35), in: Capsule())
    .contentShape(Capsule())
  }
}

/// 構図の見本の、小さな丸い写真。写真がないときは `fallback` の色に絵を重ねる。
struct PresetCover: View {
  let preset: CompositionPreset
  let fallback: Color

  var body: some View {
    Group {
      if let name = preset.coverName {
        BundledPhoto(name: name, maxPixel: 120)
      } else {
        Circle().fill(fallback)
          .overlay {
            if let symbol = preset.coverSymbol {
              Image(systemName: symbol).font(.system(size: 12))
            }
          }
      }
    }
    .frame(width: 28, height: 28)
    .clipShape(Circle())
  }
}
