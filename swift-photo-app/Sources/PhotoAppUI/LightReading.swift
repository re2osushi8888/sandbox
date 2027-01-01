import PhotoAppCore
import SwiftUI

/// 影から光の向きを予想するコラム。写真を横にめくり、ボタンで答えの矢印を出す。
struct LightReading: View {
  let examples: [LightExample]

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      VStack(alignment: .leading, spacing: 6) {
        Text("影から光の向きを読む")
          .scaledFont(14, .bold)
          .foregroundStyle(Theme.accentText)
        Text("点線は影です。光は、影の反対側から来ます。")
          .scaledFont(16)
      }
      .padding(.horizontal, 21)

      ScrollView(.horizontal) {
        HStack(alignment: .top, spacing: 14) {
          ForEach(examples) { example in
            LightCard(example: example)
              .containerRelativeFrame(.horizontal) { width, _ in width * 0.78 }
          }
        }
        .scrollTargetLayout()
      }
      .contentMargins(.horizontal, 21, for: .scrollContent)
      .scrollTargetBehavior(.viewAligned)
      .scrollIndicators(.hidden)
    }
  }
}

private struct LightCard: View {
  let example: LightExample
  @State var showsAnswer = false

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      BundledPhoto(name: example.id, maxPixel: 1200)
        .aspectRatio(3 / 4, contentMode: .fit)
        .overlay { LightDrawing(example: example, showsRay: showsAnswer) }
        .clipShape(.rect(cornerRadius: 18))
      // 答えを出しても下の手順が動かないように、長いほうの高さをいつも空けておく。
      ZStack(alignment: .topLeading) {
        caption(example.hint).opacity(showsAnswer ? 0 : 1).accessibilityHidden(showsAnswer)
        caption(example.answer).opacity(showsAnswer ? 1 : 0).accessibilityHidden(!showsAnswer)
      }
      Button {
        showsAnswer.toggle()
      } label: {
        Text(showsAnswer ? "矢印を隠す" : "光の向きを見る")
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
  }

  private func caption(_ text: String) -> some View {
    Text(text)
      .scaledFont(15, .medium)
      .fixedSize(horizontal: false, vertical: true)
  }
}

/// 影の点線と、光の矢印。矢印の根元には太陽の印を置く。
private struct LightDrawing: View {
  let example: LightExample
  let showsRay: Bool

  var body: some View {
    Canvas { context, size in
      let shadow = Path(example.shadow.outline(in: size))
      stroke(shadow, in: context, width: 2.5, dash: [7.5, 7.5])
      guard showsRay else { return }

      stroke(Path(example.ray.arrow(in: size)), in: context, width: 6)
      let sun = CGPoint(
        x: example.ray.from.x * size.width, y: example.ray.from.y * size.height)
      let circle = Path(ellipseIn: CGRect(x: sun.x - 19, y: sun.y - 19, width: 38, height: 38))
      context.fill(circle, with: .color(Theme.accent))
      context.stroke(circle, with: .color(Theme.ink), lineWidth: 1.5)
      var icon = context.resolve(Image(systemName: "sun.max.fill"))
      icon.shading = .color(Theme.ink)
      context.draw(icon, in: CGRect(x: sun.x - 12, y: sun.y - 12, width: 24, height: 24))
    }
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }

  /// 白い窓の前でも暗い影の上でも見えるように、濃い線で縁どる。
  private func stroke(
    _ path: Path, in context: GraphicsContext, width: CGFloat, dash: [CGFloat] = []
  ) {
    func style(_ width: CGFloat) -> StrokeStyle {
      StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round, dash: dash)
    }
    context.stroke(path, with: .color(Theme.ink.opacity(0.7)), style: style(width + 2.5))
    context.stroke(path, with: .color(Theme.accent), style: style(width))
  }
}
