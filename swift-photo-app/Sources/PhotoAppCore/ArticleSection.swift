/// コツの一覧の見出しひとつ分。
public struct ArticleSection: Identifiable, Equatable, Sendable {
  public let title: String
  public let articles: [Article]

  public var id: String { title }
}

extension ArticleSection {
  /// そのモードのコツを、見出しごとにまとめたもの。並び順がそのまま一覧の順番になる。
  public static func list(for mode: ShootingMode) -> [ArticleSection] {
    let groups: [(String, [Article.ID])] =
      switch mode {
      case .food:
        [
          ("置き方と角度", [.subject, .cleanup, .angles]),
          ("光と明るさ", [.windowLight, .yellowLight, .brightness]),
          ("距離と倍率", [.distance, .zoomQuality]),
          ("おいしそうに見せる", [.glossAndCut, .ramen, .hands]),
        ]
      case .person:
        [
          ("基本", [.faceLight, .faceDistance, .cameraHeight, .behindHead, .calling]),
          ("自撮り", [.selfie, .groupSelfie, .viewSelfie]),
        ]
      case .landscape:
        [
          ("基本", [.horizonPosition, .nearObject, .skyBrightness, .straightBuilding, .zoomChoice]),
          ("0.5（超広角）で撮る", [.wideView, .wideGround, .wideLookUp, .widePuddle, .wideFrame]),
        ]
      }
    let articles = Article.list(for: mode)
    return groups.map { title, ids in
      ArticleSection(
        title: title, articles: ids.compactMap { id in articles.first { $0.id == id } })
    }
  }
}
