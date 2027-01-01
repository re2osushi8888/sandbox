import PhotoAppCore
import SwiftUI

/// 選んでいる構図の作例。横にめくって見る。
struct ExamplesSheet: View {
  let preset: CompositionPreset
  @State private var showsGuide = true
  @State private var showsExplanation = false

  var body: some View {
    // 文字を大きくしても、下のボタンまで届くようにする。
    ScrollView { content }
      .scrollBounceBehavior(.basedOnSize)
      .creamSheet()
      .sheet(isPresented: $showsExplanation) { ExplanationSheet(preset: preset) }
  }

  private var content: some View {
    VStack(alignment: .leading, spacing: 18) {
      HStack {
        VStack(alignment: .leading, spacing: 4) {
          Text("\(preset.name)の作例")
            .scaledFont(16, .medium)
          Text(preset.technique)
            .scaledFont(32, .bold)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
        Spacer()
        if !preset.examples.isEmpty { guideToggle }
      }
      .padding(.horizontal, 21)
      .padding(.top, 34)

      if preset.examples.isEmpty {
        Text("作例は準備中です")
          .scaledFont(15)
          .padding(.horizontal, 21)
      }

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

      Button("この撮り方の説明") { showsExplanation = true }
        .buttonStyle(PrimaryButtonStyle())
        .padding(.horizontal, 21)
    }
    .padding(.bottom, 24)
  }

  private var guideToggle: some View {
    Button {
      showsGuide.toggle()
    } label: {
      Text(showsGuide ? "線を隠す" : "線を表示")
        .scaledFont(14, .semibold)
        .foregroundStyle(Theme.accentText)
        .padding(.horizontal, 14)
        .frame(minHeight: 36)
        .background(Theme.accent.opacity(0.3), in: Capsule())
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }

  private func card(_ example: Example) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      BundledPhoto(name: example.id, maxPixel: 1200)
        .aspectRatio(3 / 4, contentMode: .fit)
        .overlay {
          // 白いお皿が多いので、撮影画面と違って線にも目立つ色を使う。
          GuideDrawing(color: Theme.accent, lineWidth: 2.5) {
            example.mark.outline(in: $0)
          }
          .opacity(showsGuide ? 1 : 0)
          .animation(.easeOut(duration: 0.2), value: showsGuide)
        }
        .clipShape(.rect(cornerRadius: 18))
      Text(example.caption)
        .scaledFont(15, .medium)
        .fixedSize(horizontal: false, vertical: true)
    }
    .accessibilityElement(children: .combine)
  }
}

/// 撮り方の説明。向いている主役を先に見せて、目の前の料理に合うかを判断できるようにする。
private struct ExplanationSheet: View {
  let preset: CompositionPreset

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        VStack(alignment: .leading, spacing: 4) {
          Text("「\(preset.name)」の撮り方は")
            .scaledFont(16, .medium)
          HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(preset.technique)
              .scaledFont(32, .bold)
            Text("といいます")
              .scaledFont(16, .medium)
          }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
        section("向いている主役", preset.subjects)
        section("こう写る", preset.effect)
        StepList(steps: preset.steps)
      }
      .padding(.horizontal, 21)
      .padding(.top, 34)
      .padding(.bottom, 24)
    }
    .creamSheet()
  }

  private func section(_ title: String, _ text: String) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(title)
        .scaledFont(14, .bold)
        .foregroundStyle(Theme.accentText)
      Text(text)
        .scaledFont(16)
        .lineSpacing(5)
        .fixedSize(horizontal: false, vertical: true)
    }
  }
}
