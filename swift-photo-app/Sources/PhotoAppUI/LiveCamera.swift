@preconcurrency import AVFoundation
import PhotoAppCore
import SwiftUI

/// 背面カメラを操作する。可変の状態はすべて `queue` の上だけで触る。
public final class LiveCamera: CameraClient, @unchecked Sendable {
  private let session = AVCaptureSession()
  private let output = AVCapturePhotoOutput()
  private let queue = DispatchQueue(label: "PhotoApp.camera")
  private let frames = AVCaptureVideoDataOutput()
  private let framesQueue = DispatchQueue(label: "PhotoApp.frames", qos: .utility)
  private let backdropMaker: BackdropMaker
  public let backdrops: AsyncStream<Backdrop>
  private var device: AVCaptureDevice?
  private var receivers: [Int64: PhotoReceiver] = [:]

  public init() {
    // 描画が追いつかないときは古いコマを捨て、最新の1枚だけを残す。
    let (stream, continuation) = AsyncStream.makeStream(
      of: Backdrop.self, bufferingPolicy: .bufferingNewest(1))
    backdrops = stream
    backdropMaker = BackdropMaker { continuation.yield($0) }
  }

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

  public func setZoom(display: Double, smoothly: Bool) {
    #if os(iOS)
      queue.async {
        guard let device = self.device, (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        let factor = deviceZoomFactor(
          display: display,
          displayMultiplier: Double(device.displayVideoZoomFactorMultiplier),
          supported: Double(
            device.minAvailableVideoZoomFactor)...Double(device.maxAvailableVideoZoomFactor))
        if smoothly {
          device.ramp(toVideoZoomFactor: factor, withRate: 8)
        } else {
          device.videoZoomFactor = factor
        }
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

    // 背景は飾りなので、使えない機種では敷かずに撮影だけ続ける。
    if session.canAddOutput(frames) {
      frames.alwaysDiscardsLateVideoFrames = true
      frames.setSampleBufferDelegate(backdropMaker, queue: framesQueue)
      session.addOutput(frames)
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

/// 映像から背景用のコマを作る。`last` は映像を受け取るキューの上だけで触る。
private final class BackdropMaker: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate,
  @unchecked Sendable
{
  private let interval = 1.0 / 15
  private let yield: @Sendable (Backdrop) -> Void
  private var last = 0.0

  init(yield: @escaping @Sendable (Backdrop) -> Void) {
    self.yield = yield
  }

  func captureOutput(
    _ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
    from connection: AVCaptureConnection
  ) {
    let time = sampleBuffer.presentationTimeStamp.seconds
    guard abs(time - last) >= interval, let buffer = sampleBuffer.imageBuffer else { return }
    last = time
    // 映像はセンサーの横向きのまま届くので、縦向きに直す。
    if let backdrop = Backdrop(CIImage(cvPixelBuffer: buffer).oriented(.right)) {
      yield(backdrop)
    }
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
