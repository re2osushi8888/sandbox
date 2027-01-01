import CoreGraphics
import Foundation
import ImageIO

/// 撮影データを、画面に見えていた範囲に切り抜く。
public enum PhotoCropper {
  public enum Failure: Error {
    case unreadable, unwritable
  }

  /// 画像の中央から、指定した縦横比（幅 ÷ 高さ）で取れる最大の範囲。
  public static func centeredCrop(of size: CGSize, aspect: CGFloat) -> CGRect {
    guard size.width > 0, size.height > 0, aspect > 0 else {
      return CGRect(origin: .zero, size: size)
    }
    let isWider = size.width / size.height > aspect
    let width = isWider ? (size.height * aspect).rounded() : size.width
    let height = isWider ? size.height : (size.width / aspect).rounded()
    return CGRect(
      x: ((size.width - width) / 2).rounded(.down),
      y: ((size.height - height) / 2).rounded(.down),
      width: width, height: height)
  }

  /// 向きを正したうえで中央を切り抜き、撮影情報を引き継いだ写真を元の形式で返す。
  public static func crop(_ data: Data, aspect: CGFloat) throws -> Data {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int
    else { throw Failure.unreadable }

    // 切り抜く必要がなければ、画質を落とさないように撮ったまま返す。
    // 向きが 5 以上の写真は、記録された幅と高さが見た目と逆になる。
    let isSideways = (properties[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
    let size = CGSize(
      width: isSideways ? height : width, height: isSideways ? width : height)
    if centeredCrop(of: size, aspect: aspect).size == size { return data }

    let photo = try UprightPhoto(data)
    let upright = CGSize(width: photo.image.width, height: photo.image.height)
    guard let cropped = photo.image.cropping(to: centeredCrop(of: upright, aspect: aspect))
    else { throw Failure.unreadable }
    return try photo.encode(cropped)
  }
}

/// 向きを正して展開した写真。加工したあと、撮影情報を引き継いで元の形式に戻せる。
struct UprightPhoto {
  let image: CGImage
  private let type: CFString
  private let properties: [CFString: Any]

  init(_ data: Data) throws {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Int,
      let height = properties[kCGImagePropertyPixelHeight] as? Int
    else { throw PhotoCropper.Failure.unreadable }
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: max(width, height),
    ]
    guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
    else { throw PhotoCropper.Failure.unreadable }
    self.image = image
    self.properties = properties
    type = CGImageSourceGetType(source) ?? "public.jpeg" as CFString
  }

  func encode(_ image: CGImage) throws -> Data {
    var metadata: [CFString: Any] = [
      kCGImagePropertyOrientation: 1,
      kCGImageDestinationLossyCompressionQuality: 0.92,
    ]
    for key in [kCGImagePropertyExifDictionary, kCGImagePropertyGPSDictionary] {
      metadata[key] = properties[key]
    }
    if var tiff = properties[kCGImagePropertyTIFFDictionary] as? [CFString: Any] {
      tiff[kCGImagePropertyTIFFOrientation] = 1
      metadata[kCGImagePropertyTIFFDictionary] = tiff
    }

    let output = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(output, type, 1, nil)
    else { throw PhotoCropper.Failure.unwritable }
    CGImageDestinationAddImage(destination, image, metadata as CFDictionary)
    guard CGImageDestinationFinalize(destination) else { throw PhotoCropper.Failure.unwritable }
    return output as Data
  }
}
