import PhotoAppCore
import SwiftUI

/// コツの一覧。
struct TipsSheet: View {
  let mode: ShootingMode
  let shoot: (Article) -> Void
  @State private var opened: Article?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 22) {
        Text("撮り方のコツ")
          .scaledFont(24, .bold)
        ForEach(ArticleSection.list(for: mode)) { section in
          VStack(alignment: .leading, spacing: 8) {
            Text(section.title)
              .scaledFont(16, .bold)
              .accessibilityAddTraits(.isHeader)
            card(section.articles)
          }
        }
      }
      .padding(.horizontal, 21)
      .padding(.top, 34)
      .padding(.bottom, 24)
    }
    .buttonStyle(.plain)
    .creamSheet()
    .sheet(item: $opened) { ArticleSheet(article: $0, shoot: shoot) }
  }

  private func card(_ articles: [Article]) -> some View {
    VStack(spacing: 0) {
      ForEach(articles) { article in
        if article != articles.first { Divider().padding(.leading, 84) }
        Button {
          opened = article
        } label: {
          row(article)
        }
      }
    }
    .background(Theme.card, in: .rect(cornerRadius: 18))
  }

  private func row(_ article: Article) -> some View {
    HStack(spacing: 14) {
      ArticleThumbnail(article: article, maxPixel: 240)
        .frame(width: 56, height: 56)
        .clipShape(.rect(cornerRadius: 11))
      Text(article.title)
        .scaledFont(16, .semibold)
      Spacer(minLength: 0)
      Image(systemName: "chevron.right")
        .scaledFont(14, .semibold)
        .foregroundStyle(Theme.sketch)
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 10)
    .contentShape(Rectangle())
  }
}
