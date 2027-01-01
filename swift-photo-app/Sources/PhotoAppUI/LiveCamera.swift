@preconcurrency import AVFoundation
import PhotoAppCore
import SwiftUI

/// 背面カメラを操作する。可変の状態は `requests` を除いて `queue` の上だけで触る。
public final class LiveCamera: CameraClient, @unchecked Sendable {
  private let session = AVCaptureSession()
  private let output = AVCapturePhotoOutput()
  private let queue = DispatchQueue(label: "PhotoApp.camera")
  private let frames = AVCaptureVideoDataOutput()
  private let framesQueue = DispatchQueue(label: "PhotoApp.frames", qos: .utility)
  private let backdropMaker: BackdropMaker
  public let backdrops: AsyncStream<Backdrop>
  private var device: AVCaptureDevice?
  private var side = CameraSide.back
  private var receivers: [Int64: PhotoReceiver] = [:]
  private let requests = CameraRequests()
  private var errorObserver: (any NSObjectProtocol)?

  public init() {
    // 描画が追いつかないときは古いコマを捨て、最新の1枚だけを残す。
    let (stream, continuation) = AsyncStream.makeStream(
      of: Backdrop.self, bufferingPolicy: .bufferingNewest(1))
    backdrops = stream
    backdropMaker = BackdropMaker { continuation.yield($0) }
  }

  public func start(side: CameraSide, zoom: Double) async throws(CameraError) {
    guard await AVCaptureDevice.requestAccess(for: .video) else { throw .denied }
    let failure: CameraError? = await withCheckedContinuation { continuation in
      queue.async {
        do {
          try self.configure(side: side)
          // 仮想カメラは超広角で始まる。映像が出てから倍率を変えると、レンズの切り替えで一瞬途切れるため、先に決める。
          self.setInitialZoom(zoom)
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

  public func use(_ side: CameraSide) {
    request { $0.side = side }
  }

  public func setZoom(display: Double, smoothly: Bool) {
    request { $0.zoom = CameraRequests.ZoomRequest(display: display, smoothly: smoothly) }
  }

  public func setExposure(_ value: Double) {
    request { $0.exposure = value }
  }

  public func setFocus(_ focus: Focus) {
    request { $0.focus = focus }
  }

  public func setBackdropsEnabled(_ isEnabled: Bool) {
    backdropMaker.setEnabled(isEnabled, on: framesQueue)
  }

  /// 最新の依頼だけを残し、実行待ちの仕事がなければ1つ積む。
  /// 構図を続けて変えても、途中の設定やカメラの切り替えを順に実行しない。
  private func request(_ update: (inout CameraRequests.Values) -> Void) {
    if requests.update(update) { queue.async { self.applyRequests() } }
  }

  /// 切り替え、倍率、明るさ、ピントの順に、最新の依頼を反映する。
  private func applyRequests() {
    let values = requests.take()
    if let side = values.side { switchCamera(to: side) }
    #if os(iOS)
      guard values.hasSettings, let device, (try? device.lockForConfiguration()) != nil else {
        return
      }
      defer { device.unlockForConfiguration() }
      if let zoom = values.zoom {
        let factor = Self.zoomFactor(display: zoom.display, on: device)
        if zoom.smoothly {
          device.ramp(toVideoZoomFactor: factor, withRate: 8)
        } else {
          device.videoZoomFactor = factor
        }
      }
      if let value = values.exposure {
        let bias = min(
          max(Float(value), device.minExposureTargetBias), device.maxExposureTargetBias)
        device.setExposureTargetBias(bias)
      }
      if let focus = values.focus {
        let focusMode: AVCaptureDevice.FocusMode =
          focus.isChosen ? .autoFocus : .continuousAutoFocus
        if device.isFocusPointOfInterestSupported, device.isFocusModeSupported(focusMode) {
          device.focusPointOfInterest = focus.devicePoint(for: side)
          device.focusMode = focusMode
        }
        if device.isExposurePointOfInterestSupported,
          device.isExposureModeSupported(.continuousAutoExposure)
        {
          device.exposurePointOfInterest = focus.devicePoint(for: side)
          device.exposureMode = .continuousAutoExposure
        }
        device.isSubjectAreaChangeMonitoringEnabled = focus.isChosen
      }
    #endif
  }

  private func setInitialZoom(_ display: Double) {
    #if os(iOS)
      guard let device, (try? device.lockForConfiguration()) != nil else { return }
      defer { device.unlockForConfiguration() }
      device.videoZoomFactor = Self.zoomFactor(display: display, on: device)
    #endif
  }

  #if os(iOS)
    private static func zoomFactor(display: Double, on device: AVCaptureDevice) -> Double {
      deviceZoomFactor(
        display: display,
        displayMultiplier: Double(device.displayVideoZoomFactorMultiplier),
        supported: Double(
          device.minAvailableVideoZoomFactor)...Double(device.maxAvailableVideoZoomFactor))
    }
  #endif

  private func switchCamera(to side: CameraSide) {
    guard side != self.side, device != nil, let camera = Self.camera(side),
      let input = try? AVCaptureDeviceInput(device: camera)
    else { return }
    session.beginConfiguration()
    defer { session.commitConfiguration() }
    let previous = session.inputs
    previous.forEach(session.removeInput)
    guard session.canAddInput(input) else {
      previous.forEach(session.addInput)
      keepPortrait()
      return
    }
    session.addInput(input)
    keepPortrait()
    device = camera
    self.side = side
    backdropMaker.setMirrored(side == .front, on: framesQueue)
  }

  public func blink() {
    #if os(iOS)
      queue.async {
        guard let device = self.device, device.hasTorch, device.isTorchAvailable,
          Self.setTorch(.on, on: device)
        else { return }
        // 消し忘れるとつきっぱなしになるので、消せるまで少し間をあけて繰り返す。
        self.turnOffTorch(device, retries: 5)
      }
    #endif
  }

  #if os(iOS)
    private func turnOffTorch(_ device: AVCaptureDevice, retries: Int) {
      queue.asyncAfter(deadline: .now() + 0.1) {
        if !Self.setTorch(.off, on: device), retries > 0 {
          self.turnOffTorch(device, retries: retries - 1)
        }
      }
    }

    private static func setTorch(_ mode: AVCaptureDevice.TorchMode, on device: AVCaptureDevice)
      -> Bool
    {
      guard (try? device.lockForConfiguration()) != nil else { return false }
      defer { device.unlockForConfiguration() }
      device.torchMode = mode
      return true
    }
  #endif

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

  private func configure(side: CameraSide) throws {
    guard device == nil else { return }
    guard let camera = Self.camera(side) else {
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

    keepPortrait()

    // 背景は飾りなので、使えない機種では敷かずに撮影だけ続ける。
    if session.canAddOutput(frames) {
      frames.alwaysDiscardsLateVideoFrames = true
      frames.setSampleBufferDelegate(backdropMaker, queue: framesQueue)
      session.addOutput(frames)
    }
    device = camera
    self.side = side
    backdropMaker.setMirrored(side == .front, on: framesQueue)
    restartAfterErrors()
  }

  /// 電話などの割り込みからは自動で戻るが、システムのカメラ機能が落ちたときは止まったままになるので、動かし直す。
  private func restartAfterErrors() {
    errorObserver = NotificationCenter.default.addObserver(
      forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: nil
    ) { [weak self] _ in
      guard let self else { return }
      // 壊れたままのときに、休みなく繰り返さないようにする。
      queue.asyncAfter(deadline: .now() + 1) {
        if !self.session.isRunning { self.session.startRunning() }
      }
    }
  }

  /// アプリは縦向き固定なので、写真も常に縦向きで記録する。カメラをつなぎ直すたびに設定が要る。
  private func keepPortrait() {
    if let connection = output.connection(with: .video),
      connection.isVideoRotationAngleSupported(90)
    {
      connection.videoRotationAngle = 90
    }
  }

  /// 背面では、レンズを自動で切り替えられる仮想カメラを優先する。近づくとマクロにも切り替わる。
  private static func camera(_ side: CameraSide) -> AVCaptureDevice? {
    #if os(iOS)
      if side == .front {
        return AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front)
      }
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

/// まだ反映していないカメラの設定。項目ごとに最新の依頼だけを持つ。
private final class CameraRequests: @unchecked Sendable {
  struct ZoomRequest {
    let display: Double
    let smoothly: Bool
  }

  struct Values {
    var side: CameraSide?
    var zoom: ZoomRequest?
    var exposure: Double?
    var focus: Focus?

    var hasSettings: Bool { zoom != nil || exposure != nil || focus != nil }
  }

  private let lock = NSLock()
  private var values = Values()
  private var isScheduled = false

  /// 依頼を書き換える。反映を待つ仕事がまだなく、積む必要があるときは true。
  func update(_ body: (inout Values) -> Void) -> Bool {
    lock.withLock {
      body(&values)
      defer { isScheduled = true }
      return !isScheduled
    }
  }

  func take() -> Values {
    lock.withLock {
      defer {
        values = Values()
        isScheduled = false
      }
      return values
    }
  }
}

/// 映像から背景用のコマを作る。可変の状態は映像を受け取るキューの上だけで触る。
private final class BackdropMaker: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate,
  @unchecked Sendable
{
  // 30fps のコマに当たって取りこぼさないように、少し短くする。
  private let interval = 1.0 / 10 - 0.01
  private let yield: @Sendable (Backdrop) -> Void
  private var last = 0.0
  private var isMirrored = false
  private var isEnabled = true

  init(yield: @escaping @Sendable (Backdrop) -> Void) {
    self.yield = yield
  }

  func setMirrored(_ isMirrored: Bool, on queue: DispatchQueue) {
    queue.async { self.isMirrored = isMirrored }
  }

  func setEnabled(_ isEnabled: Bool, on queue: DispatchQueue) {
    queue.async { self.isEnabled = isEnabled }
  }

  func captureOutput(
    _ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
    from connection: AVCaptureConnection
  ) {
    let time = sampleBuffer.presentationTimeStamp.seconds
    guard isEnabled, abs(time - last) >= interval, let buffer = sampleBuffer.imageBuffer else {
      return
    }
    last = time
    // 映像はセンサーの横向きのまま届くので、縦向きに直す。前面は画面と同じく鏡の向きにする。
    if let backdrop = Backdrop(
      CIImage(cvPixelBuffer: buffer).oriented(isMirrored ? .leftMirrored : .right))
    {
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
