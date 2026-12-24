import Foundation

/// 撮影した写真（JPEG データ）をディレクトリに保存する。
public struct PhotoStore: Sendable {
  public let directory: URL

  public init(directory: URL) {
    self.directory = directory
  }

  /// 写真を `photo-yyyyMMdd-HHmmss-SSS.jpg` の名前で保存し、保存先の URL を返す。
  @discardableResult
  public func save(_ data: Data, capturedAt date: Date, timeZone: TimeZone = .current) throws -> URL
  {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let url = directory.appendingPathComponent(Self.fileName(for: date, timeZone: timeZone))
    try data.write(to: url, options: .atomic)
    return url
  }

  /// 撮影日時からファイル名を作る（ロケールに依存しないように固定フォーマットを使う）。
  public static func fileName(for date: Date, timeZone: TimeZone = .current) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    let parts = calendar.dateComponents(
      [.year, .month, .day, .hour, .minute, .second, .nanosecond], from: date)
    let millis = (parts.nanosecond ?? 0) / 1_000_000
    let stamp = [
      pad(parts.year ?? 0, 4), pad(parts.month ?? 0, 2), pad(parts.day ?? 0, 2), "-",
      pad(parts.hour ?? 0, 2), pad(parts.minute ?? 0, 2), pad(parts.second ?? 0, 2), "-",
      pad(millis, 3),
    ].joined()
    return "photo-\(stamp).jpg"
  }

  private static func pad(_ value: Int, _ width: Int) -> String {
    let digits = String(value)
    return String(repeating: "0", count: max(0, width - digits.count)) + digits
  }

  /// 写真の保存先の既定値（~/Pictures/PhotoApp）。
  public static var defaultDirectory: URL {
    FileManager.default.urls(for: .picturesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("PhotoApp", isDirectory: true)
  }
}
