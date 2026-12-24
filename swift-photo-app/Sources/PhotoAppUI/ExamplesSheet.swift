import PhotoAppCore
import SwiftUI

/// 選んでいる構図の作例。横にめくって見る。
struct ExamplesSheet: View {
  let preset: CompositionPreset
  @State private var showsGuide = true

  var body: some View {
    VStack(alignment: .leading, spacing: 18) {
      HStack {
        VStack(alignment: .leading, spacing: 4) {
          Text("\(preset.name)の作例")
            .font(.system(size: 24, weight: .bold))
          Text("この撮り方は「\(preset.technique)」といいます")
            .font(.system(size: 13))
            .opacity(0.7)
        }
        Spacer()
        guideToggle
      }
      .padding(.horizontal, 21)
      .padding(.top, 34)

      ScrollView(.horizontal) {
        HStack(alignment: .top, spacing: 14) {
          ForEach(preset.examples) { example in
            card(example)
              .containerRelativeFrame(.horizontal) { width, _ in width * 0.78 }
          }
        }
        .scrollTargetLayout()
      }
      .contentMargins(.horizontal, 21, for: .scrollContent)
      .scrollTargetBehavior(.viewAligned)
      .scrollIndicators(.hidden)

      Spacer(minLength: 0)
    }
    .foregroundStyle(Theme.ink)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Theme.cream)
    .environment(\.colorScheme, .light)
    .presentationDetents([.fraction(0.7)])
    .presentationDragIndicator(.visible)
    .presentationCornerRadius(30)
    .presentationBackground(Theme.cream)
  }

  private var guideToggle: some View {
    Button {
      showsGuide.toggle()
    } label: {
      Text(showsGuide ? "線を隠す" : "線を表示")
        .font(.system(size: 14, weight: .semibold))
        .foregroundStyle(Theme.accentText)
        .padding(.horizontal, 14)
        .frame(height: 36)
        .background(Theme.accent.opacity(0.3), in: Capsule())
    }
    .buttonStyle(.plain)
  }

  private func card(_ example: Example) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      BundledPhotos.image(example.id)
        .resizable()
        .aspectRatio(3 / 4, contentMode: .fit)
        .overlay {
          // 白いお皿が多いので、撮影画面と違って線にも目立つ色を使う。
          GuideDrawing(color: Theme.accent, lineWidth: 2.5, dotRadius: 8) {
            example.mark.geometry(in: $0)
          }
          .opacity(showsGuide ? 1 : 0)
          .animation(.easeOut(duration: 0.2), value: showsGuide)
        }
        .clipShape(.rect(cornerRadius: 18))
      Text(example.caption)
        .font(.system(size: 15, weight: .medium))
        .fixedSize(horizontal: false, vertical: true)
    }
    .accessibilityElement(children: .combine)
  }
}
