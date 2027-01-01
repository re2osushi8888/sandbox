import Foundation
import PhotoAppCore

/// 設定を UserDefaults に JSON で残す。
enum PreferencesStore {
  private static let key = "preferences"

  static func load() -> Preferences {
    Preferences.decoded(from: UserDefaults.standard.data(forKey: key))
  }

  static func save(_ preferences: Preferences) {
    UserDefaults.standard.set(preferences.encoded, forKey: key)
  }
}

extension CameraModel {
  /// 保存してある設定で始め、変わるたびに保存するモデル。
  @MainActor public static func stored(
    camera: any CameraClient, savePhoto: @escaping @Sendable (Data) async throws -> Void
  ) -> CameraModel {
    CameraModel(
      state: CameraState(preferences: PreferencesStore.load()), camera: camera,
      savePhoto: savePhoto, savePreferences: PreferencesStore.save)
  }
}
