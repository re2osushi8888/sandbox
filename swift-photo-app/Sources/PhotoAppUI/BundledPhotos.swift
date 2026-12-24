import ImageIO
import PhotoAppCore
import SwiftUI

/// パッケージに同梱した写真。今はデザイン画像から切り出した仮素材。
enum BundledPhotos {
  /// 画面を描き直すたびに読み込まないように、一度読んだ写真を残す。
  @MainActor private static var cache: [String: Image] = [:]

  @MainActor static func image(_ name: String) -> Image {
    if let cached = cache[name] { return cached }
    let image = load(name)
    cache[name] = image
    return image
  }

  private static func load(_ name: String) -> Image {
    guard let url = Bundle.module.url(forResource: name, withExtension: "jpg"),
      let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
    else { return Image(systemName: "photo") }
    return Image(decorative: image, scale: 1)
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

/// 親の大きさいっぱいに写真を敷く。はみ出した分がレイアウトに影響しないようにする。
struct FillImage: View {
  let image: Image

  var body: some View {
    Color.clear
      .overlay { image.resizable().scaledToFill() }
      .clipped()
  }
}

/// 撮影データを、表示に必要な大きさに縮小して敷く。
struct ShotImage: View {
  let photo: Data
  let maxPixel: Int
  @State private var decoded: CGImage?

  var body: some View {
    ZStack {
      Theme.night
      if let decoded {
        FillImage(image: Image(decorative: decoded, scale: 1))
      }
    }
    .task(id: photo) {
      let (photo, maxPixel) = (photo, maxPixel)
      decoded = await Task.detached { BundledPhotos.downsampled(photo, maxPixel: maxPixel) }.value
    }
  }
}

extension CompositionPreset {
  /// 選ぶときの見本。作例の1枚目を使う。
  @MainActor var cover: Image { BundledPhotos.image(examples.first?.id ?? "") }
}

extension Article {
  @MainActor var thumbnail: Image {
    switch id {
    case .ramen: BundledPhotos.image("ramen")
    case .cCurve: BundledPhotos.image("omurice")
    case .triangle: BundledPhotos.image("teishoku")
    case .windowLight: BundledPhotos.image("parfait")
    case .angles: BundledPhotos.image("donburi")
    }
  }

  /// アシスト線が描き込まれた解説用の写真。線が切れないように全幅で見せる。
  @MainActor var guidedPhoto: Image? {
    switch id {
    case .cCurve: BundledPhotos.image("pasta-guide")
    case .triangle: BundledPhotos.image("parfait-guide")
    default: nil
    }
  }
}
