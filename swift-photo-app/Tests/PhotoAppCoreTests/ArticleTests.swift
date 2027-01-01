import CoreGraphics
import Foundation
import ImageIO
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

  @Test("一覧の見出しには、そのモードのコツが1本ずつ漏れなく入る", arguments: ShootingMode.allCases)
  func sectionsCoverEveryArticle(mode: ShootingMode) {
    let sections = ArticleSection.list(for: mode)
    let listed = sections.flatMap(\.articles).map(\.id.rawValue)
    #expect(listed.sorted() == Article.list(for: mode).map(\.id.rawValue).sorted())
    #expect(sections.allSatisfy { !$0.articles.isEmpty })
    #expect(Set(sections.map(\.id)).count == sections.count)
  }

  @Test("本文は2文まで、手順は3〜4つ")
  func shape() {
    for article in Article.all {
      #expect((3...4).contains(article.steps.count), "\(article.title)")
      #expect(article.body.split(whereSeparator: { "。\n".contains($0) }).count <= 2)
    }
  }

  @Test("コツと作例の写真は、縦 3:4 で、表示に足りる大きさがある")
  func photoFiles() throws {
    let folder = URL(filePath: #filePath).deletingLastPathComponent()
      .appending(path: "../../Sources/PhotoAppUI/Resources/Examples")
    let names =
      Article.all.compactMap(\.photoName) + Article.all.flatMap(\.lights).map(\.id)
      + CompositionPreset.all.flatMap(\.examples).map(\.id)
    for name in Set(names) {
      let url = folder.appending(path: "\(name).jpg")
      let source = try #require(CGImageSourceCreateWithURL(url as CFURL, nil), "\(name)")
      let image = try #require(CGImageSourceCreateImageAtIndex(source, 0, nil), "\(name)")
      #expect(image.width >= 675, "\(name)")
      #expect(abs(Double(image.width) / Double(image.height) - 0.75) < 0.01, "\(name)")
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

  @Test("倍率を決めるコツは、撮り方も決めていて、倍率のボタンにある値を使う")
  func zoomIsSelectable() {
    for article in Article.all {
      guard let zoom = article.zoom else { continue }
      let preset = article.presetID.map { CompositionPreset.preset($0) }
      #expect(preset.map { Zoom.stops(for: $0.side).contains(zoom) } == true, "\(article.title)")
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

  @Test("光の矢印は写真の中に収まり、影のほうへ向かう")
  func lightPointsTowardShadow() {
    let frame = CGRect(x: 0, y: 0, width: 1, height: 1)
    for light in Article.all.flatMap(\.lights) {
      let (from, to) = (light.ray.from, light.ray.to)
      #expect(frame.contains(from) && frame.contains(to), "\(light.id)")
      let shadow = light.shadow.outline(in: CGSize(width: 1, height: 1)).boundingBox
      let toShadow = CGPoint(x: shadow.midX - from.x, y: shadow.midY - from.y)
      let along = (to.x - from.x) * toShadow.x + (to.y - from.y) * toShadow.y
      #expect(along > 0, "\(light.id)")
    }
  }
}
