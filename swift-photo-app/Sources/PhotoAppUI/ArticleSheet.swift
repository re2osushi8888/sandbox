import PhotoAppCore
import SwiftUI

/// コツ1本の中身。
struct ArticleSheet: View {
  let article: Article
  let shoot: (Article) -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        Text(article.title)
          .font(.system(size: 24, weight: .bold))
          .padding(.horizontal, 21)
        // コラムがあるコツは、そちらの写真が見本を兼ねる。
        if article.lights.isEmpty {
          ArticleThumbnail(article: article, maxPixel: 1200)
            .aspectRatio(4 / 3, contentMode: .fit)
            .clipShape(.rect(cornerRadius: 18))
            .padding(.horizontal, 21)
        }
        Text(article.body)
          .font(.system(size: 16))
          .lineSpacing(5)
          .fixedSize(horizontal: false, vertical: true)
          .padding(.horizontal, 21)
        // 写真を横にめくるので、画面の端まで使う。
        if !article.lights.isEmpty { LightReading(examples: article.lights) }
        StepList(steps: article.steps)
          .padding(.horizontal, 21)
        if let id = article.presetID {
          Button(shootLabel(id)) { shoot(article) }
            .buttonStyle(PrimaryButtonStyle())
            .padding(.horizontal, 21)
        }
      }
      .padding(.top, 34)
      .padding(.bottom, 24)
    }
    .creamSheet()
  }

  private func shootLabel(_ id: CompositionPreset.ID) -> String {
    let name = CompositionPreset.preset(id).name
    return article.zoom.map { "「\(name)」を\(Zoom.number($0))で撮る" } ?? "「\(name)」で撮る"
  }
}
