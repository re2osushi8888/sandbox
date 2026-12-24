import Foundation
import Testing

@testable import PhotoAppCore

@Suite("PhotoStore")
struct PhotoStoreTests {
  private func makeTempDirectory() throws -> URL {
    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent("PhotoStoreTests-\(UUID().uuidString)", isDirectory: true)
    try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    return url
  }

  @Test("ファイル名は撮影日時から固定フォーマットで作られる")
  func fileNameFormat() throws {
    let utc = try #require(TimeZone(identifier: "UTC"))
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = utc
    let date = calendar.date(
      from: DateComponents(
        year: 2026, month: 3, day: 9, hour: 7, minute: 5, second: 4, nanosecond: 123_456_789
      ))!

    #expect(PhotoStore.fileName(for: date, timeZone: utc) == "photo-20260309-070504-123.jpg")
  }

  @Test("写真データは指定したディレクトリに保存され、内容が一致する")
  func saveWritesFile() throws {
    let directory = try makeTempDirectory()
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = PhotoStore(directory: directory.appendingPathComponent("nested"))
    let payload = Data([0xFF, 0xD8, 0xFF, 0xE0])

    let url = try store.save(payload, capturedAt: Date())

    #expect(url.deletingLastPathComponent().lastPathComponent == "nested")
    #expect(url.pathExtension == "jpg")
    #expect(try Data(contentsOf: url) == payload)
  }

  @Test("連続して保存しても別のファイルになる（ミリ秒が違う場合）")
  func consecutiveSavesDoNotOverwrite() throws {
    let directory = try makeTempDirectory()
    defer { try? FileManager.default.removeItem(at: directory) }
    let store = PhotoStore(directory: directory)
    let first = Date(timeIntervalSince1970: 1_000_000)
    let second = first.addingTimeInterval(0.5)

    let urlA = try store.save(Data([1]), capturedAt: first)
    let urlB = try store.save(Data([2]), capturedAt: second)

    #expect(urlA != urlB)
    #expect(try Data(contentsOf: urlA) == Data([1]))
    #expect(try Data(contentsOf: urlB) == Data([2]))
  }
}
