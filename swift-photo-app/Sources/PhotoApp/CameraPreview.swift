import AVFoundation
import AppKit
import SwiftUI

/// AVCaptureSession のライブ映像を表示する。
struct CameraPreview: NSViewRepresentable {
  let session: AVCaptureSession

  func makeNSView(context: Context) -> PreviewView {
    let view = PreviewView()
    view.previewLayer?.session = session
    view.previewLayer?.videoGravity = .resizeAspectFill
    return view
  }

  func updateNSView(_ nsView: PreviewView, context: Context) {}
}

final class PreviewView: NSView {
  override init(frame frameRect: NSRect) {
    super.init(frame: frameRect)
    wantsLayer = true
  }

  required init?(coder: NSCoder) {
    super.init(coder: coder)
    wantsLayer = true
  }

  override func makeBackingLayer() -> CALayer {
    AVCaptureVideoPreviewLayer()
  }

  var previewLayer: AVCaptureVideoPreviewLayer? {
    layer as? AVCaptureVideoPreviewLayer
  }
}
