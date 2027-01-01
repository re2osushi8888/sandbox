import CoreGraphics
import Foundation
import ImageIO
import Testing

@testable import PhotoAppCore

@Suite("整える")
struct PhotoTonerTests {
  private let natural = ToneStats(median: 0.5, highlight: 0.95, red: 1.05, blue: 0.9)
  private let tungsten = ToneStats(median: 0.3, highlight: 0.65, red: 1.3, blue: 0.45)

  @Test("もともと自然な写真は、ほとんど変えない")
  func keepsNatural() {
    for mode in [ShootingMode.food, .person] {
      #expect(ToneRecipe(natural, mode: mode).isSubtle)
    }
  }

  @Test("暗くて黄色い写真は、明るくして黄色を減らす。人物は弱めにする")
  func fixesTungsten() {
    let food = ToneRecipe(tungsten, mode: .food)
    let person = ToneRecipe(tungsten, mode: .person)
    #expect(!food.isSubtle)
    #expect(food.green > 1 && food.lift > 0)
    #expect(food.blue / food.red > person.blue / person.red)
    #expect(person.blue / person.red > 1)
    // 打ち消しきらず、温かみを残す。
    #expect(food.blue / food.red < tungsten.red / tungsten.blue)
  }

  @Test("風景は色をはっきりさせ、夕焼けの色は直さない")
  func landscape() {
    let recipe = ToneRecipe(tungsten, mode: .landscape)
    #expect(recipe.red == recipe.green && recipe.green == recipe.blue)
    #expect(recipe.saturation > 1 && recipe.contrast > 0)
    #expect(recipe.green < ToneRecipe(tungsten, mode: .food).green)
    #expect(!ToneRecipe(natural, mode: .landscape).isSubtle)
  }

  @Test("白いものがない写真では、料理の色を照明の色と取り違えない")
  func ignoresSaturatedFood() {
    let stats = PhotoToner.stats(Array(repeating: SIMD3(0.9, 0.5, 0.1), count: 100))
    #expect(stats.red == 1 && stats.blue == 1)
  }

  @Test("送る写真は、大きさと形式と撮影情報を保ち、向きを正して明るくする", arguments: ["public.jpeg", "public.heic"])
  func tonesData(type: String) throws {
    let photo = try makePhoto(type: type)
    let toned = try PhotoToner.tone(photo, mode: .food)
    let source = try #require(CGImageSourceCreateWithData(toned as CFData, nil))
    #expect(CGImageSourceGetType(source) as String? == type)
    let info = try #require(
      CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any])
    #expect(info[kCGImagePropertyPixelWidth] as? Int == 300)
    #expect(info[kCGImagePropertyPixelHeight] as? Int == 400)
    #expect((info[kCGImagePropertyOrientation] as? Int ?? 1) == 1)
    let exif = info[kCGImagePropertyExifDictionary] as? [CFString: Any]
    #expect(exif?[kCGImagePropertyExifUserComment] as? String == "test")

    let (before, after) = (try color(of: photo), try color(of: toned))
    #expect(after.y > before.y)
    #expect(after.z / after.x > before.z / before.x)
  }

  /// 暗い電球色の、横向きで記録された 400×300 の写真。
  private func makePhoto(type: String) throws -> Data {
    let space = try #require(CGColorSpace(name: CGColorSpace.displayP3))
    let context = try #require(
      CGContext(
        data: nil, width: 400, height: 300, bitsPerComponent: 8, bytesPerRow: 0,
        space: space,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
    context.setFillColor(red: 0.6, green: 0.5, blue: 0.33, alpha: 1)
    context.fill(CGRect(x: 0, y: 0, width: 400, height: 300))
    let image = try #require(context.makeImage())
    let data = NSMutableData()
    let destination = try #require(
      CGImageDestinationCreateWithData(data, type as CFString, 1, nil))
    CGImageDestinationAddImage(
      destination, image,
      [
        kCGImagePropertyOrientation: 6,
        kCGImagePropertyExifDictionary: [kCGImagePropertyExifUserComment: "test"],
      ] as CFDictionary)
    #expect(CGImageDestinationFinalize(destination))
    return data as Data
  }

  /// 写真全体の平均の色。
  private func color(of data: Data) throws -> SIMD3<Double> {
    let image = try UprightPhoto(data).image
    var pixel = [UInt8](repeating: 0, count: 4)
    let space = try #require(CGColorSpace(name: CGColorSpace.sRGB))
    let context = try #require(
      CGContext(
        data: &pixel, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
        space: space,
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
    context.draw(image, in: CGRect(x: 0, y: 0, width: 1, height: 1))
    return SIMD3(Double(pixel[0]), Double(pixel[1]), Double(pixel[2]))
  }
}
