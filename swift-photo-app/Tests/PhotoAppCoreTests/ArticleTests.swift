import Testing

@testable import PhotoAppCore

@Suite("コツ")
struct ArticleTests {
  @Test("どのモードにもコツがある", arguments: ShootingMode.allCases)
  func everyModeHasArticles(mode: ShootingMode) {
    #expect(!Article.list(for: mode).isEmpty)
  }

  @Test("idは重ならず、すべてのidにコツがある")
  func uniqueIDs() {
    let ids = Article.all.map(\.id)
    #expect(Set(ids).count == ids.count)
    #expect(Set(ids) == Set(Article.ID.allCases))
  }

  @Test("本文は2文まで、手順は3〜4つ")
  func shape() {
    for article in Article.all {
      #expect((3...4).contains(article.steps.count), "\(article.title)")
      #expect(article.body.split(whereSeparator: { "。\n".contains($0) }).count <= 2)
    }
  }

  @Test("撮り方のボタンは、同じモードの構図につながる")
  func presetBelongsToMode() {
    for article in Article.all {
      if let id = article.presetID {
        #expect(CompositionPreset.preset(id).mode == article.mode, "\(article.title)")
      }
    }
  }

  @Test("作例を写真にするコツは、人物と風景の構図を指す")
  func examplePhotoPreset() {
    for article in Article.all {
      if case .example(let id, _) = article.photo {
        #expect(CompositionPreset.preset(id).mode == article.mode, "\(article.title)")
      }
    }
  }
}
