import ImageIO
import PhotoAppCore
import SwiftUI

/// パッケージに同梱した写真。どれも縦 3:4。
enum BundledPhotos {
  /// 何度も出す小さな写真だけを残す。大きな写真は1枚で約4MBになるので、表示している間だけ持つ。
  private static let maxCachedPixel = 240
  @MainActor private static var cache: [String: CGImage] = [:]

  private static func key(_ name: String, _ maxPixel: Int) -> String { "\(name)@\(maxPixel)" }

  @MainActor static func cached(_ name: String, maxPixel: Int) -> CGImage? {
    cache[key(name, maxPixel)]
  }

  /// 縮小と展開をメインスレッドの外で済ませる。
  @MainActor static func load(_ name: String, maxPixel: Int) async -> CGImage? {
    if let cached = cached(name, maxPixel: maxPixel) { return cached }
    let image = await Task.detached { thumbnail(name, maxPixel: maxPixel) }.value
    if let image, maxPixel <= maxCachedPixel { cache[key(name, maxPixel)] = image }
    return image
  }

  private static func thumbnail(_ name: String, maxPixel: Int) -> CGImage? {
    guard let url = Bundle.module.url(forResource: name, withExtension: "jpg"),
      let source = CGImageSourceCreateWithURL(url as CFURL, nil)
    else { return nil }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceShouldCacheImmediately: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixel,
    ]
    return CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
  }

  static func data(_ name: String) -> Data? {
    Bundle.module.url(forResource: name, withExtension: "jpg").flatMap { try? Data(contentsOf: $0) }
  }

  static func downsampled(_ data: Data, maxPixel: Int) -> CGImage? {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: maxPixel,
    ]
    return CGImageSourceCreateWithData(data as CFData, nil).flatMap {
      CGImageSourceCreateThumbnailAtIndex($0, 0, options as CFDictionary)
    }
  }
}

extension BundledPhotos {
  /// 縮小し、`tone` があれば整える。
  static func rendered(_ data: Data, maxPixel: Int, tone: ShootingMode?) -> CGImage? {
    let image = downsampled(data, maxPixel: maxPixel)
    guard let tone else { return image }
    return image.flatMap { PhotoToner.tone($0, mode: tone) ?? $0 }
  }
}

/// 親の大きさいっぱいに写真を敷く。はみ出した分がレイアウトに影響しないようにする。
struct FillImage: View {
  let image: Image

  var body: some View {
    Color.clear
      .overlay { image.resizable().scaledToFill() }
      .clipped()
  }
}

/// 写真を敷き、縦にはみ出す分を `focus`（0 で上端、1 で下端）に寄せて切り抜く。
private struct FocusedImage: View {
  let image: CGImage
  let focus: Double

  var body: some View {
    GeometryReader { proxy in
      let (width, height) = (CGFloat(image.width), CGFloat(image.height))
      let scale = max(proxy.size.width / width, proxy.size.height / height)
      Image(decorative: image, scale: 1)
        .resizable()
        .frame(width: width * scale, height: height * scale)
        .offset(
          x: (proxy.size.width - width * scale) / 2,
          y: (proxy.size.height - height * scale) * focus)
    }
    .clipped()
  }
}

/// 同梱の写真を、親の大きさいっぱいに敷く。読み込めるまでは同じ大きさの下地を出す。
/// `maxPixel` は表示に必要な長辺の画素数。小さな表示で大きな写真を展開しないようにする。
struct BundledPhoto: View {
  let name: String
  let maxPixel: Int
  var focus: Double = 0.5
  @State private var loaded: (name: String, image: CGImage)?

  var body: some View {
    if let image = BundledPhotos.cached(name, maxPixel: maxPixel)
      ?? loaded.flatMap({ $0.name == name ? $0.image : nil })
    {
      FocusedImage(image: image, focus: focus)
    } else {
      Theme.sketch.opacity(0.15)
        .task(id: name) {
          if let image = await BundledPhotos.load(name, maxPixel: maxPixel) {
            loaded = (name, image)
          }
        }
    }
  }
}

/// 撮影データを、表示に必要な大きさに縮小して敷く。
struct ShotImage: View {
  let photo: Data
  let maxPixel: Int
  var tone: ShootingMode?
  @State private var decoded: CGImage?

  var body: some View {
    ZStack {
      Theme.night
      if let decoded {
        FillImage(image: Image(decorative: decoded, scale: 1))
      }
    }
    .task(id: Request(photo: photo, tone: tone)) {
      let (photo, maxPixel, tone) = (photo, maxPixel, tone)
      let image = await Task.detached {
        BundledPhotos.rendered(photo, maxPixel: maxPixel, tone: tone)
      }.value
      // 続けて切り替えたとき、古い結果で上書きしない。
      if !Task.isCancelled { decoded = image }
    }
  }
}

extension ShotImage {
  private struct Request: Equatable {
    let photo: Data
    let tone: ShootingMode?
  }
}

extension CompositionPreset {
  /// 選ぶときの見本の写真。作例の1枚目を使う。
  var coverName: String? { examples.first?.id }

  /// 作例がないときに、見本の代わりに出す絵。同じ撮り方のコツが持っているものを使う。
  var coverSymbol: String? {
    for article in Article.all where article.presetID == id {
      if case .symbol(let name) = article.photo { return name }
    }
    return nil
  }
}

/// コツの写真。作例がまだ届いていないときは、写真の代わりに色を敷く。
struct ArticleThumbnail: View {
  let article: Article
  let maxPixel: Int

  var body: some View {
    if let name = article.photoName {
      BundledPhoto(name: name, maxPixel: maxPixel, focus: article.photoFocus)
    } else if case .symbol(let name) = article.photo {
      Theme.accent.opacity(0.3).overlay {
        GeometryReader { proxy in
          Image(systemName: name)
            .resizable()
            .scaledToFit()
            .foregroundStyle(Theme.accentText)
            .padding(proxy.size.height * 0.2)
            .frame(width: proxy.size.width, height: proxy.size.height)
        }
      }
    } else {
      Theme.cream.overlay { Image(systemName: "photo").foregroundStyle(Theme.sketch) }
    }
  }
}
