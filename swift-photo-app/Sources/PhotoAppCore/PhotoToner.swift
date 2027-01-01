import CoreGraphics
import CoreImage
import CoreImage.CIFilterBuiltins
import Foundation
import ImageIO

/// 「整える」の強さを決めるために、写真から測った値。色は 0〜1。
struct ToneStats: Equatable {
  /// 真ん中の明るさ。
  var median: Double
  /// いちばん明るい所（上から2%）の明るさ。
  var highlight: Double
  /// 白いお皿や壁らしい所の、緑を 1 としたときの赤と青の量（リニア）。電球の下では赤が多く青が少ない。
  var red = 1.0
  var blue = 1.0
}

/// 写真ごとに決めた「整える」の強さ。
struct ToneRecipe: Equatable {
  var red: Double
  var green: Double
  var blue: Double
  /// 中間の明るさを持ち上げる量。
  var lift: Double
  /// 暗い所と明るい所の差を広げる量。
  var contrast = 0.0
  /// 色の濃さ。1 で元のまま。
  var saturation = 1.0

  init(_ stats: ToneStats, mode: ShootingMode) {
    // もともと自然な色の写真には効かせない。電球色が強いほど効かせ、温かみは少し残す。
    let cast = log(stats.red / stats.blue)
    let amount = Self.warmthStrength(mode) * min(max((cast - 0.45) / 0.4, 0), 1)
    let (r, b) = (
      min(max(pow(stats.red, -amount), 0.6), 1), min(max(pow(stats.blue, -amount), 1), 2.2)
    )
    // いちばん明るい所が灰色に沈んでいたら、白へ近づける。
    // 風景は、夕暮れや曇りの雰囲気が消えないように控えめにする。
    let gain = min(
      max(pow(0.93 / max(stats.highlight, 0.1), 2.2 * 0.8), 1), mode == .landscape ? 1.18 : 2)
    let scale = gain / (0.2126 * r + 0.7152 + 0.0722 * b)
    (red, green, blue) = (r * scale, scale, b * scale)
    let middle = stats.median * pow(gain, 1 / 2.2)
    if mode == .landscape {
      lift = min(max((0.42 - middle) * 0.4, 0), 0.07)
      contrast = 0.03
      saturation = 1.14
    } else {
      lift = min(max((0.5 - middle) * 0.5, 0), 0.13)
    }
  }

  /// 人物は、肌の色が変わりすぎないように弱めにする。風景は、夕焼けの色を消さないように直さない。
  private static func warmthStrength(_ mode: ShootingMode) -> Double {
    switch mode {
    case .food: 0.65
    case .person: 0.45
    case .landscape: 0
    }
  }

  /// かけても見た目がほとんど変わらない。
  var isSubtle: Bool {
    lift < 0.03 && saturation == 1 && [red, green, blue].allSatisfy { abs($0 - 1) < 0.1 }
  }
}

/// 料理と人物は明るく自然な色に、風景は空や緑をはっきりさせて整える。元の写真は変えない。
public enum PhotoToner {
  private static let context = CIContext(options: [.cacheIntermediates: false])

  /// 整えても見た目がほとんど変わらないか。
  public static func isSubtle(_ image: CGImage, mode: ShootingMode) -> Bool {
    recipe(for: CIImage(cgImage: image), mode: mode).isSubtle
  }

  /// 画面に出す写真を整える。
  public static func tone(_ image: CGImage, mode: ShootingMode) -> CGImage? {
    let input = CIImage(cgImage: image)
    let recipe = recipe(for: input, mode: mode)
    // P3 で撮った写真の鮮やかさを落とさないように、元の色空間で書き出す。
    let space =
      image.colorSpace.flatMap { $0.model == .rgb && $0.supportsOutput ? $0 : nil }
      ?? CGColorSpace(name: CGColorSpace.sRGB)
    return context.createCGImage(
      apply(recipe, to: input), from: input.extent, format: .RGBA8, colorSpace: space)
  }

  /// 送るための写真を整え、撮影情報を引き継いで元の形式で返す。
  public static func tone(_ data: Data, mode: ShootingMode) throws -> Data {
    let photo = try UprightPhoto(data)
    guard let toned = tone(photo.image, mode: mode) else { throw PhotoCropper.Failure.unreadable }
    return try photo.encode(toned)
  }

  private static func apply(_ recipe: ToneRecipe, to input: CIImage) -> CIImage {
    let balance = CIFilter.colorMatrix()
    balance.inputImage = input
    balance.rVector = CIVector(x: recipe.red, y: 0, z: 0)
    balance.gVector = CIVector(x: 0, y: recipe.green, z: 0)
    balance.bVector = CIVector(x: 0, y: 0, z: recipe.blue)
    let curve = CIFilter.toneCurve()
    curve.inputImage = balance.outputImage
    curve.point0 = CGPoint(x: 0, y: 0)
    curve.point1 = CGPoint(x: 0.25, y: 0.25 + recipe.lift * 0.8 - recipe.contrast)
    curve.point2 = CGPoint(x: 0.5, y: 0.5 + recipe.lift)
    curve.point3 = CGPoint(x: 0.75, y: 0.75 + recipe.lift * 0.6 + recipe.contrast)
    curve.point4 = CGPoint(x: 1, y: 1)
    // 色の濃さは全体に同じだけ変える。薄い色だけを濃くすると、曇り空が青緑に寄る。
    let color = CIFilter.colorControls()
    color.inputImage = curve.outputImage
    color.saturation = Float(recipe.saturation)
    return color.outputImage?.cropped(to: input.extent) ?? input
  }

  private static func recipe(for image: CIImage, mode: ShootingMode) -> ToneRecipe {
    ToneRecipe(stats(image), mode: mode)
  }

  /// 小さく縮めてから測る。表示用と送る用で大きさが違っても、ほぼ同じ結果になる。
  private static func stats(_ image: CIImage) -> ToneStats {
    let scale = min(96 / max(image.extent.width, image.extent.height), 1)
    let resize = CIFilter.lanczosScaleTransform()
    resize.inputImage = image.clampedToExtent()
    resize.scale = Float(scale)
    let (width, height) = (
      max(Int(image.extent.width * scale), 1), max(Int(image.extent.height * scale), 1)
    )
    var pixels = [Float](repeating: 0, count: width * height * 4)
    guard let small = resize.outputImage else { return ToneStats(median: 0.5, highlight: 1) }
    context.render(
      small, toBitmap: &pixels, rowBytes: width * 16,
      bounds: CGRect(x: 0, y: 0, width: width, height: height), format: .RGBAf,
      colorSpace: CGColorSpace(name: CGColorSpace.sRGB))
    return stats(
      stride(from: 0, to: pixels.count, by: 4).map {
        SIMD3(Double(pixels[$0]), Double(pixels[$0 + 1]), Double(pixels[$0 + 2]))
      })
  }

  static func stats(_ colors: [SIMD3<Double>]) -> ToneStats {
    func light(_ c: SIMD3<Double>) -> Double { 0.2126 * c.x + 0.7152 * c.y + 0.0722 * c.z }
    let sorted = colors.map(light).sorted()
    func level(_ ratio: Double) -> Double { sorted[Int(Double(sorted.count - 1) * ratio)] }
    var stats = ToneStats(median: level(0.5), highlight: level(0.98))

    // 明るめで、電球色の範囲（赤≧緑≧青）にあり、色が濃すぎない所を、白いものとみなす。
    let bright = level(0.7)
    let whites = colors.filter { c in
      let y = light(c)
      return y >= bright && y > 0.15 && y < 0.98 && c.x >= c.y - 0.02 && c.y >= c.z - 0.02
        && 1 - c.min() / max(c.max(), 0.001) < 0.55
    }
    // 白いものがほとんどなければ、料理の色を照明の色と取り違えないように、色は直さない。
    guard whites.count > colors.count / 25 else { return stats }
    let sum = whites.reduce(SIMD3<Double>.zero) { sum, c in
      sum + SIMD3(linear(c.x), linear(c.y), linear(c.z))
    }
    (stats.red, stats.blue) = (sum.x / sum.y, sum.z / sum.y)
    return stats
  }

  private static func linear(_ value: Double) -> Double { pow(max(value, 0.001), 2.2) }
}
