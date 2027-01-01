/// 撮り方のコツ1本分。
public struct Article: Identifiable, Equatable, Sendable {
  public enum ID: String, CaseIterable, Sendable {
    // 料理
    case subject, cleanup, windowLight, angles, hands, ramen
    case yellowLight, glossAndCut, distance, zoomQuality, brightness
    // 人物
    case faceLight, faceDistance, cameraHeight, behindHead, calling, selfie, groupSelfie, viewSelfie
    // 風景
    case horizonPosition, nearObject, skyBrightness, straightBuilding, zoomChoice
    case wideView, wideGround, wideLookUp, widePuddle, wideFrame
  }

  /// 見出しの横と本文の上に出す写真。
  public enum Photo: Equatable, Sendable {
    /// 同梱している写真のファイル名。
    case bundled(String)
    /// 構図の作例の何枚目か。作例が足りなければ1枚目、1枚もなければ写真なしになる。
    case example(CompositionPreset.ID, index: Int)
    /// 合う写真がないときに、写真の代わりに出す SF Symbols の絵。
    case symbol(String)
  }

  public let id: ID
  public let mode: ShootingMode
  /// 何の話かがそのまま分かる見出し。飾った言い回しにしない。
  public let title: String
  public let body: String
  public let steps: [String]
  public let photo: Photo
  /// 縦 3:4 の写真を切り抜くときの位置。0 で上端、1 で下端に寄せる。主役が切れないように決める。
  public var photoFocus: Double = 0.5
  /// 撮り方がひとつに決まるコツだけが持つ。ボタンを押すと、この撮り方に切り替わる。
  public var presetID: CompositionPreset.ID? = nil
  /// 撮り方のおすすめと違う倍率で撮るコツだけが持つ。ボタンを押すと、この倍率にする。
  public var zoom: Double? = nil
  /// 影から光の向きを読むコラム。光のコツだけが持つ。
  public var lights: [LightExample] = []
}

extension Article {
  /// そのモードのコツ。一覧での分け方と順番は `ArticleSection` で決める。
  public static func list(for mode: ShootingMode) -> [Article] {
    all.filter { $0.mode == mode }
  }

  public static let all: [Article] = food + person + landscape

  /// 写真のファイル名。作例が空のあいだ（写真の到着前）は nil。
  public var photoName: String? {
    switch photo {
    case .bundled(let name):
      return name
    case .example(let presetID, let index):
      let examples = CompositionPreset.preset(presetID).examples
      return (examples.indices.contains(index) ? examples[index] : examples.first)?.id
    case .symbol:
      return nil
    }
  }
}
