import PhotoAppCore
import SwiftUI

/// コラム1本の解説画面。
struct ArticleScreen: View {
  let article: Article
  let shoot: (CompositionPreset.ID) -> Void
  @Environment(\.dismiss) private var dismiss

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        hero
          .frame(height: 454)
          .clipped()
          .overlay {
            LinearGradient(
              colors: [Theme.night.opacity(0.7), .clear], startPoint: .top, endPoint: .center)
          }
        VStack(alignment: .leading, spacing: 16) {
          Text(article.headline)
            .font(.system(size: 27, weight: .heavy, design: .serif))
            .lineLimit(1)
            .minimumScaleFactor(0.7)
          Text(article.body)
            .font(.system(size: 16))
            .lineSpacing(6)
          stepList
        }
        .padding(18)
      }
    }
    .ignoresSafeArea(edges: .top)
    .safeAreaInset(edge: .bottom) {
      Button("この構図で撮る") { shoot(article.presetID) }
        .buttonStyle(PrimaryButtonStyle())
        .padding(.horizontal, 18)
        .padding(.vertical, 12)
        .background(Theme.cream)
    }
    .overlay(alignment: .top) { bar }
    .foregroundStyle(Theme.ink)
    .background(Theme.cream)
    .environment(\.colorScheme, .light)
  }

  @ViewBuilder private var hero: some View {
    if let photo = article.guidedPhoto {
      ZStack(alignment: .bottom) {
        Theme.night
        photo.resizable().scaledToFit()
          .mask {
            LinearGradient(
              stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.06)],
              startPoint: .top, endPoint: .bottom)
          }
      }
    } else {
      FillImage(image: article.thumbnail)
    }
  }

  private var bar: some View {
    ZStack {
      Text(article.label)
        .font(.system(size: 17, weight: .semibold))
        .shadow(color: .black.opacity(0.5), radius: 4)
      Button {
        dismiss()
      } label: {
        Image(systemName: "chevron.left")
          .font(.system(size: 17, weight: .semibold))
          .frame(width: 42, height: 42)
          .glassCapsule()
      }
      .buttonStyle(.plain)
      .accessibilityLabel("戻る")
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .foregroundStyle(Theme.line)
    .padding(.horizontal, 20)
  }

  private var stepList: some View {
    VStack(spacing: 0) {
      ForEach(Array(article.steps.enumerated()), id: \.offset) { index, step in
        if index > 0 { Divider().padding(.leading, 62) }
        HStack(spacing: 15) {
          Text("\(index + 1)")
            .font(.system(size: 16, weight: .bold))
            .foregroundStyle(Theme.accent)
            .frame(width: 30, height: 30)
            .background(Theme.accent.opacity(0.13), in: Circle())
          Text(step).font(.system(size: 16, weight: .medium))
          Spacer(minLength: 0)
        }
        .padding(.horizontal, 17)
        .frame(minHeight: 46)
      }
    }
    .padding(.vertical, 2)
    .background(Theme.card, in: .rect(cornerRadius: 18))
  }
}
