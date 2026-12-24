import PhotoAppCore
import SwiftUI

/// コラムの一覧。
struct TipsSheet: View {
  let shoot: (CompositionPreset.ID) -> Void
  @State private var opened: Article?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        Text("撮り方のコツ")
          .font(.system(size: 28, weight: .bold))
          .padding(.horizontal, 8)
          .padding(.top, 32)
        featuredCard
        articleList
      }
      .padding(.horizontal, 13)
      .padding(.bottom, 24)
    }
    .buttonStyle(.plain)
    .foregroundStyle(Theme.ink)
    .background(Theme.cream)
    .environment(\.colorScheme, .light)
    .presentationDetents([.fraction(0.83), .large])
    .presentationDragIndicator(.visible)
    .presentationCornerRadius(30)
    .presentationBackground(Theme.cream)
    #if os(iOS)
      .fullScreenCover(item: $opened) { ArticleScreen(article: $0, shoot: shoot) }
    #else
      .sheet(item: $opened) { ArticleScreen(article: $0, shoot: shoot) }
    #endif
  }

  private var featuredCard: some View {
    let article = Article.featured
    return Button {
      opened = article
    } label: {
      FillImage(image: article.thumbnail)
        .frame(height: 232)
        .overlay {
          LinearGradient(
            colors: [.clear, Theme.night.opacity(0.8)], startPoint: .center, endPoint: .bottom)
        }
        .overlay(alignment: .bottomLeading) {
          VStack(alignment: .leading, spacing: 8) {
            Text(article.title).font(.system(size: 24, weight: .bold))
            Text(article.topic).font(.system(size: 14, weight: .medium))
          }
          .multilineTextAlignment(.leading)
          .foregroundStyle(Theme.line)
          .padding(18)
        }
        .clipShape(.rect(cornerRadius: 18))
    }
  }

  private var articleList: some View {
    VStack(spacing: 0) {
      ForEach(Article.list) { article in
        if article != Article.list.first { Divider() }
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
      FillImage(image: article.thumbnail)
        .frame(width: 98, height: 72)
        .clipShape(.rect(cornerRadius: 11))
      Text(article.title)
        .font(.system(size: 15, weight: .bold))
        .lineSpacing(3)
        .multilineTextAlignment(.leading)
        .fixedSize()
      Spacer(minLength: 0)
      ArticleSketch(id: article.id).frame(width: 72, height: 54)
      Image(systemName: "chevron.right")
        .font(.system(size: 14, weight: .semibold))
        .foregroundStyle(Theme.sketch)
    }
    .padding(8)
    .contentShape(Rectangle())
  }
}
