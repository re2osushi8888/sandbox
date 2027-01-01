import CoreImage
import CoreImage.CIFilterBuiltins
import SwiftUI

/// 画面の背景に敷く、ぼかした映像の1コマ。
///
/// 引き伸ばして使うので、ごく小さく縮めてからぼかす。全画面をぼかすより負荷がずっと小さい。
public struct Backdrop: @unchecked Sendable {
  let image: CGImage

  private static let context = CIContext(options: [.cacheIntermediates: false])
  private static let shortSide: CGFloat = 36

  init?(_ source: CIImage) {
    let extent = source.extent
    guard extent.width > 0, extent.height > 0, !extent.isInfinite else { return nil }

    let shrink = CIFilter.lanczosScaleTransform()
    shrink.inputImage = source
    shrink.scale = Float(Self.shortSide / min(extent.width, extent.height))
    guard let shrunk = shrink.outputImage else { return nil }

    // 表示のたびに全画面で彩度を変えなくて済むように、縮めた画像のうちに済ませる。
    let saturate = CIFilter.colorControls()
    saturate.inputImage = shrunk
    saturate.saturation = 1.3
    let small = saturate.outputImage ?? shrunk

    let blur = CIFilter.gaussianBlur()
    blur.inputImage = small.clampedToExtent()
    blur.radius = 3
    guard
      let image = blur.outputImage.flatMap({
        Self.context.createCGImage($0, from: small.extent.integral.insetBy(dx: 1, dy: 1))
      })
    else { return nil }
    self.image = image
  }

  init?(photo: Data) {
    guard let small = BundledPhotos.downsampled(photo, maxPixel: 400) else { return nil }
    self.init(CIImage(cgImage: small))
  }
}

/// ぼかした映像を敷き、上に載せる文字が読める暗さに整える。
struct BackdropView: View {
  let backdrop: Backdrop?

  var body: some View {
    Theme.night
      .overlay {
        if let backdrop {
          Image(decorative: backdrop.image, scale: 1)
            .resizable()
            .interpolation(.high)
            .scaledToFill()
        }
      }
      // 真っ白な写真でも、上の文字とのコントラストが 4.5:1 を超える暗さ。
      .overlay(Theme.night.opacity(0.7))
      .clipped()
      .ignoresSafeArea()
      .accessibilityHidden(true)
  }
}

/// 撮影中の背景。映像の更新で撮影画面全体が描き直されないように、ここだけで受け取る。
struct LiveBackdrop: View {
  let model: CameraModel

  var body: some View {
    BackdropView(backdrop: model.backdrop)
  }
}

/// 撮った写真から作る、確認画面の背景。
struct PhotoBackdrop: View {
  let photo: Data
  @State private var backdrop: Backdrop?

  var body: some View {
    BackdropView(backdrop: backdrop)
      .task(id: photo) {
        let photo = photo
        let image = await Task.detached { Backdrop(photo: photo) }.value
        // 続けてめくったとき、前の写真の背景で上書きしない。
        if !Task.isCancelled { backdrop = image }
      }
  }
}
