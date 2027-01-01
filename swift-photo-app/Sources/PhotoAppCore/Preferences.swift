import Foundation

/// 使う人が変えられる設定。最初の1枚を撮るのに設定は要らないので、項目はこの2つだけにしている。
public struct Preferences: Codable, Equatable, Sendable {
  /// 起動したときのモード。そのモードの並びの先頭が、最初の構図になる。
  public var startMode = ShootingMode.food
  /// 構図の並び順。モードごとに分けて読むので、1本のリストにまとめている。
  private var order = CompositionPreset.all.map(\.id)

  public init() {}

  /// 保存された値は、あとから構図が増えたり、壊れたりしていることがある。足りない構図は標準の順で後ろに足し、知らない・重複・ほかのモードの id は読み飛ばす。
  public func presets(for mode: ShootingMode) -> [CompositionPreset] {
    var seen = Set<CompositionPreset.ID>()
    let known = order.map(CompositionPreset.preset).filter {
      $0.mode == mode && seen.insert($0.id).inserted
    }
    return known + mode.presets.filter { !seen.contains($0.id) }
  }

  /// 標準の並びのままか。起動するモードは含めない。
  public var hasDefaultOrder: Bool {
    ShootingMode.allCases.allSatisfy { presets(for: $0) == $0.presets }
  }

  public mutating func setOrder(_ ids: [CompositionPreset.ID], for mode: ShootingMode) {
    let others = ShootingMode.allCases.filter { $0 != mode }.flatMap { presets(for: $0).map(\.id) }
    order = others + ids
  }

  public mutating func resetOrder() {
    order = CompositionPreset.all.map(\.id)
  }

  private enum CodingKeys: String, CodingKey {
    case startMode, order
  }

  public init(from decoder: any Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    startMode = try container.decodeIfPresent(ShootingMode.self, forKey: .startMode) ?? .food
    // 知らない id が1つあっても、ほかの並びは生かす。
    let raw = try container.decodeIfPresent([String].self, forKey: .order) ?? []
    order = raw.compactMap(CompositionPreset.ID.init(rawValue:))
  }

  /// 読めないデータのときは、標準の設定にする。
  public static func decoded(from data: Data?) -> Preferences {
    data.flatMap { try? JSONDecoder().decode(Preferences.self, from: $0) } ?? Preferences()
  }

  public var encoded: Data? { try? JSONEncoder().encode(self) }
}
