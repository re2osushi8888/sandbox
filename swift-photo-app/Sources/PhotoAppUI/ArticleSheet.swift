import PhotoAppCore
import SwiftUI

/// コツ1本の中身。
struct ArticleSheet: View {
  let article: Article
  let shoot: (CompositionPreset.ID) -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        Text(article.title)
          .font(.system(size: 24, weight: .bold))
        ArticleThumbnail(article: article)
          .frame(height: 200)
          .clipShape(.rect(cornerRadius: 18))
        Text(article.body)
          .font(.system(size: 16))
          .lineSpacing(5)
          .fixedSize(horizontal: false, vertical: true)
        StepList(steps: article.steps)
        if let id = article.presetID {
          Button("「\(CompositionPreset.preset(id).name)」で撮る") { shoot(id) }
            .buttonStyle(PrimaryButtonStyle())
        }
      }
      .padding(.horizontal, 21)
      .padding(.top, 34)
      .padding(.bottom, 24)
    }
    .creamSheet()
  }
}
