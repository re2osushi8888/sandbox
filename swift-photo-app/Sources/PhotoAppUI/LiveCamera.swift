@preconcurrency import AVFoundation
import PhotoAppCore
import SwiftUI

/// 背面カメラを操作する。可変の状態はすべて `queue` の上だけで触る。
public final class LiveCamera: CameraClient, @unchecked Sendable {
  private let session = AVCaptureSession()
  private let output = AVCapturePhotoOutput()
  private let queue = DispatchQueue(label: "PhotoApp.camera")
  private var device: AVCaptureDevice?
  private var receivers: [Int64: PhotoReceiver] = [:]

  public init() {}

  public func start() async throws(CameraError) {
    guard await AVCaptureDevice.requestAccess(for: .video) else { throw .denied }
    let failure: CameraError? = await withCheckedContinuation { continuation in
      queue.async {
        do {
          try self.configure()
          self.session.startRunning()
          // startRunning は失敗してもエラーを投げないので、動いているかを確かめる。
          continuation.resume(
            returning: self.session.isRunning ? nil : .unavailable("カメラを起動できませんでした"))
        } catch {
          continuation.resume(
            returning: error as? CameraError ?? .unavailable("カメラを開けませんでした"))
        }
      }
    }
    if let failure { throw failure }
  }

  public func setZoom(display: Double) {
    #if os(iOS)
      queue.async {
        guard let device = self.device, (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        let factor = deviceZoomFactor(
          display: display,
          displayMultiplier: Double(device.displayVideoZoomFactorMultiplier),
          supported: Double(
            device.minAvailableVideoZoomFactor)...Double(device.maxAvailableVideoZoomFactor))
        device.ramp(toVideoZoomFactor: factor, withRate: 8)
      }
    #endif
  }

  public func setExposure(_ value: Double) {
    #if os(iOS)
      queue.async {
        guard let device = self.device, (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        let bias = min(
          max(Float(value), device.minExposureTargetBias), device.maxExposureTargetBias)
        device.setExposureTargetBias(bias)
      }
    #endif
  }

  public func setFocus(_ focus: Focus) {
    #if os(iOS)
      queue.async {
        guard let device = self.device, (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        let focusMode: AVCaptureDevice.FocusMode =
          focus.isChosen ? .autoFocus : .continuousAutoFocus
        if device.isFocusPointOfInterestSupported, device.isFocusModeSupported(focusMode) {
          device.focusPointOfInterest = focus.devicePoint
          device.focusMode = focusMode
        }
        if device.isExposurePointOfInterestSupported,
          device.isExposureModeSupported(.continuousAutoExposure)
        {
          device.exposurePointOfInterest = focus.devicePoint
          device.exposureMode = .continuousAutoExposure
        }
        device.isSubjectAreaChangeMonitoringEnabled = focus.isChosen
      }
    #endif
  }

  public var sceneChanges: AsyncStream<Void> {
    #if os(iOS)
      AsyncStream { continuation in
        let task = Task {
          let changes = NotificationCenter.default.notifications(
            named: AVCaptureDevice.subjectAreaDidChangeNotification)
          for await _ in changes.map({ _ in () }) { continuation.yield() }
        }
        continuation.onTermination = { _ in task.cancel() }
      }
    #else
      AsyncStream { $0.finish() }
    #endif
  }

  public func capture() async throws -> Data {
    try await withCheckedThrowingContinuation { continuation in
      queue.async {
        // 接続が切れた状態で撮影すると例外でアプリが落ちるため、先に確かめる。
        guard self.session.isRunning,
          let connection = self.output.connection(with: .video), connection.isActive
        else {
          continuation.resume(throwing: CameraError.unavailable("カメラの準備ができていません"))
          return
        }
        let settings = AVCapturePhotoSettings()
        let id = settings.uniqueID
        let receiver = PhotoReceiver { result in
          continuation.resume(with: result)
          self.queue.async { self.receivers[id] = nil }
        }
        self.receivers[id] = receiver
        self.output.capturePhoto(with: settings, delegate: receiver)
      }
    }
  }

  @MainActor public func makePreview() -> AnyView {
    #if os(iOS)
      AnyView(CameraPreview(session: session))
    #else
      AnyView(Color.black)
    #endif
  }

  private func configure() throws {
    guard device == nil else { return }
    guard let camera = Self.backCamera() else {
      throw CameraError.unavailable("カメラが見つかりません")
    }
    let input = try AVCaptureDeviceInput(device: camera)

    session.beginConfiguration()
    defer { session.commitConfiguration() }
    session.sessionPreset = .photo
    guard session.canAddInput(input) else {
      throw CameraError.unavailable("カメラを開けませんでした")
    }
    session.addInput(input)
    guard session.canAddOutput(output) else {
      session.removeInput(input)
      throw CameraError.unavailable("カメラを開けませんでした")
    }
    session.addOutput(output)

    // アプリは縦向き固定なので、写真も常に縦向きで記録する。
    if let connection = output.connection(with: .video),
      connection.isVideoRotationAngleSupported(90)
    {
      connection.videoRotationAngle = 90
    }
    device = camera
  }

  /// レンズを自動で切り替えられる仮想カメラを優先する。近づくとマクロにも切り替わる。
  private static func backCamera() -> AVCaptureDevice? {
    #if os(iOS)
      let types: [AVCaptureDevice.DeviceType] = [
        .builtInTripleCamera, .builtInDualWideCamera, .builtInDualCamera, .builtInWideAngleCamera,
      ]
      return types.lazy.compactMap { AVCaptureDevice.default($0, for: .video, position: .back) }
        .first
    #else
      return AVCaptureDevice.default(for: .video)
    #endif
  }
}

/// 1回の撮影の結果を受け取る。成功でも失敗でも、最後に必ず1度だけ `completion` を呼ぶ。
private final class PhotoReceiver: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
  private let completion: @Sendable (Result<Data, any Error>) -> Void
  private var photo: Data?

  init(completion: @escaping @Sendable (Result<Data, any Error>) -> Void) {
    self.completion = completion
  }

  func photoOutput(
    _ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto,
    error: (any Error)?
  ) {
    self.photo = photo.fileDataRepresentation()
  }

  func photoOutput(
    _ output: AVCapturePhotoOutput,
    didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: (any Error)?
  ) {
    if let photo, error == nil {
      completion(.success(photo))
    } else {
      completion(.failure(error ?? CameraError.unavailable("写真を取得できませんでした")))
    }
  }
}

#if os(iOS)
  private struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> PreviewView {
      let view = PreviewView()
      view.previewLayer?.session = session
      view.previewLayer?.videoGravity = .resizeAspectFill
      return view
    }

    func updateUIView(_ view: PreviewView, context: Context) {}
  }

  private final class PreviewView: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var previewLayer: AVCaptureVideoPreviewLayer? { layer as? AVCaptureVideoPreviewLayer }
  }
#endif
