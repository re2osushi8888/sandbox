import PhotoAppCore
import SwiftUI

/// コツの一覧。
struct TipsSheet: View {
  let shoot: (CompositionPreset.ID) -> Void
  @State private var opened: Article?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        Text("撮り方のコツ")
          .font(.system(size: 24, weight: .bold))
        VStack(spacing: 0) {
          ForEach(Article.list) { article in
            if article != Article.list.first { Divider().padding(.leading, 84) }
            Button {
              opened = article
            } label: {
              row(article)
            }
          }
        }
        .background(Theme.card, in: .rect(cornerRadius: 18))
      }
      .padding(.horizontal, 21)
      .padding(.top, 34)
      .padding(.bottom, 24)
    }
    .buttonStyle(.plain)
    .creamSheet()
    .sheet(item: $opened) { ArticleSheet(article: $0, shoot: shoot) }
  }

  private func row(_ article: Article) -> some View {
    HStack(spacing: 14) {
      FillImage(image: article.thumbnail)
        .frame(width: 56, height: 56)
        .clipShape(.rect(cornerRadius: 11))
      Text(article.title)
        .font(.system(size: 16, weight: .semibold))
      Spacer(minLength: 0)
      Image(systemName: "chevron.right")
        .font(.system(size: 14, weight: .semibold))
        .foregroundStyle(Theme.sketch)
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 10)
    .contentShape(Rectangle())
  }
}
