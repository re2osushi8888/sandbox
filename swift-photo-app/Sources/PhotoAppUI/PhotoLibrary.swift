import Foundation
import Photos

public enum PhotoLibraryError: LocalizedError {
  case denied

  public var errorDescription: String? { "設定アプリで写真への追加を許可してください" }
}

public enum PhotoLibrary {
  /// 写真アプリに追加する。求めるのは「追加のみ」の権限で、既存の写真は読まない。
  @Sendable public static func save(_ photo: Data) async throws {
    let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
    guard status == .authorized || status == .limited else { throw PhotoLibraryError.denied }
    try await PHPhotoLibrary.shared().performChanges {
      PHAssetCreationRequest.forAsset().addResource(with: .photo, data: photo, options: nil)
    }
  }
}
