// The recording camera on screen: the live picture, and takes that keep
// writing while the camera turns. Turning shows a short blur over the picture
// until the first frame of the other lens is in.
import AVFoundation
import ExpoModulesCore
import UIKit

internal final class TakeCameraException: GenericException<String> {
  override var reason: String {
    param
  }
}

final class TakeCameraView: ExpoView {
  let onReady = EventDispatcher()
  let onError = EventDispatcher()

  private let recorder = TakeRecorder()
  private let preview = AVCaptureVideoPreviewLayer()
  private let veil = UIVisualEffectView(effect: UIBlurEffect(style: .regular))
  private var opened = false
  private var turn = 0
  private var backgroundObserver: NSObjectProtocol?

  var bitrate = 16_000_000

  var facing = "front" {
    didSet {
      guard facing != oldValue else { return }
      if opened {
        showVeil()
      }
      recorder.setPosition(facing == "back" ? .back : .front)
    }
  }

  var zoom: Double = 0 {
    didSet { recorder.setZoom(zoom) }
  }

  var torch = false {
    didSet { recorder.setTorch(torch) }
  }

  var active = true {
    didSet { recorder.setActive(active) }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    backgroundColor = .black
    clipsToBounds = true

    preview.session = recorder.session
    preview.videoGravity = .resizeAspectFill
    layer.addSublayer(preview)

    veil.alpha = 0
    veil.isUserInteractionEnabled = false
    addSubview(veil)

    recorder.onReady = { [weak self] in
      DispatchQueue.main.async { self?.onReady() }
    }
    recorder.onFailure = { [weak self] message in
      DispatchQueue.main.async { self?.onError(["message": message]) }
    }
    recorder.onTurned = { [weak self] in
      DispatchQueue.main.async { self?.hideVeil() }
    }
    // The system takes the camera away in the background: the take ends there with what it has.
    backgroundObserver = NotificationCenter.default.addObserver(
      forName: UIApplication.didEnterBackgroundNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.recorder.stop()
    }
  }

  deinit {
    if let backgroundObserver {
      NotificationCenter.default.removeObserver(backgroundObserver)
    }
    recorder.close()
  }

  /** Called once the first props are in, so the camera opens on the right lens. */
  func openIfNeeded() {
    guard !opened else { return }
    opened = true
    recorder.open()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    preview.frame = bounds
    CATransaction.commit()
    veil.frame = bounds
  }

  func record(promise: Promise) {
    let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("TakeCamera", isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    } catch {
      promise.reject(TakeCameraException(error.localizedDescription))
      return
    }
    let url = folder.appendingPathComponent("\(UUID().uuidString).mov")
    recorder.record(to: url, bitrate: bitrate) { result in
      switch result {
      case .success(let file):
        promise.resolve(["uri": file.absoluteString])
      case .failure(let error):
        promise.reject(TakeCameraException(error.localizedDescription))
      }
    }
  }

  func stop() {
    recorder.stop()
  }

  private func showVeil() {
    turn += 1
    let mine = turn
    UIView.animate(withDuration: 0.1, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
      self.veil.alpha = 1
    }
    // A lens that never reports a frame still gets its picture back.
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
      guard let self, self.turn == mine else { return }
      self.hideVeil()
    }
  }

  private func hideVeil() {
    turn += 1
    UIView.animate(withDuration: 0.18, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
      self.veil.alpha = 0
    }
  }
}
