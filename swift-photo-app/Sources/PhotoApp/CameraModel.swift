@preconcurrency import AVFoundation
import Foundation
import Observation
import PhotoAppCore

/// カメラの権限取得・プレビュー用セッション・撮影を管理する。
@MainActor
@Observable
final class CameraModel {
  private(set) var isReady = false
  private(set) var isAuthorized = true
  private(set) var lastSavedURL: URL?
  private(set) var errorMessage: String?

  @ObservationIgnored let session = AVCaptureSession()
  @ObservationIgnored private let photoOutput = AVCapturePhotoOutput()
  @ObservationIgnored private let store: PhotoStore
  @ObservationIgnored private var captureDelegate: PhotoCaptureDelegate?
  @ObservationIgnored private var isConfigured = false

  init(store: PhotoStore = PhotoStore(directory: PhotoStore.defaultDirectory)) {
    self.store = store
  }

  /// 権限を確認してからセッションを構成し、プレビューを開始する。
  func start() async {
    guard await requestCameraAccess() else {
      isAuthorized = false
      return
    }
    guard configureIfNeeded() else { return }
    let session = self.session
    await withCheckedContinuation { continuation in
      DispatchQueue.global(qos: .userInitiated).async {
        session.startRunning()
        continuation.resume()
      }
    }
    isReady = session.isRunning
  }

  /// 写真を1枚撮影して保存する。
  func capturePhoto() {
    guard isReady else { return }
    let delegate = PhotoCaptureDelegate { [weak self] result in
      Task { @MainActor in
        self?.handleCapture(result)
      }
    }
    captureDelegate = delegate
    let settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
    photoOutput.capturePhoto(with: settings, delegate: delegate)
  }

  private func handleCapture(_ result: Result<Data, Error>) {
    captureDelegate = nil
    switch result {
    case .success(let data):
      do {
        lastSavedURL = try store.save(data, capturedAt: Date())
        errorMessage = nil
      } catch {
        errorMessage = "保存に失敗しました: \(error.localizedDescription)"
      }
    case .failure(let error):
      errorMessage = "撮影に失敗しました: \(error.localizedDescription)"
    }
  }

  private func requestCameraAccess() async -> Bool {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized:
      return true
    case .notDetermined:
      return await AVCaptureDevice.requestAccess(for: .video)
    default:
      return false
    }
  }

  private func configureIfNeeded() -> Bool {
    if isConfigured { return true }
    guard let device = AVCaptureDevice.default(for: .video) else {
      errorMessage = "カメラが見つかりません"
      return false
    }
    do {
      let input = try AVCaptureDeviceInput(device: device)
      session.beginConfiguration()
      session.sessionPreset = .photo
      guard session.canAddInput(input), session.canAddOutput(photoOutput) else {
        session.commitConfiguration()
        errorMessage = "カメラセッションを構成できません"
        return false
      }
      session.addInput(input)
      session.addOutput(photoOutput)
      session.commitConfiguration()
    } catch {
      errorMessage = "カメラを開けません: \(error.localizedDescription)"
      return false
    }
    isConfigured = true
    return true
  }
}

/// AVCapturePhotoOutput の完了コールバックを受け取り、JPEG データを渡す。
private final class PhotoCaptureDelegate: NSObject, AVCapturePhotoCaptureDelegate, @unchecked
  Sendable
{
  private let onFinish: @Sendable (Result<Data, Error>) -> Void

  init(onFinish: @escaping @Sendable (Result<Data, Error>) -> Void) {
    self.onFinish = onFinish
  }

  func photoOutput(
    _ output: AVCapturePhotoOutput,
    didFinishProcessingPhoto photo: AVCapturePhoto,
    error: Error?
  ) {
    if let error {
      onFinish(.failure(error))
      return
    }
    guard let data = photo.fileDataRepresentation() else {
      onFinish(.failure(CocoaError(.fileReadUnknown)))
      return
    }
    onFinish(.success(data))
  }
}
