// The camera behind TakeCameraView. Frames and sound go through data outputs
// into an AVAssetWriter, not a movie file output, so the take does not own
// the lens: turning the camera swaps the video input under a take that keeps
// writing. One file, sound unbroken, the picture holds its last frame for the
// moment the other lens needs to start.
//
// Two queues. `sessionQueue` owns the session and the devices. `dataQueue`
// receives every frame and sound buffer and owns the writer, so nothing about
// a take is touched from two threads.
import AVFoundation
import Foundation

struct TakeError: LocalizedError {
  let message: String
  init(_ message: String) { self.message = message }
  var errorDescription: String? { message }
}

private final class Take {
  let url: URL
  let bitrate: Int
  let done: (Result<URL, Error>) -> Void
  init(url: URL, bitrate: Int, done: @escaping (Result<URL, Error>) -> Void) {
    self.url = url
    self.bitrate = bitrate
    self.done = done
  }
}

final class TakeRecorder: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureAudioDataOutputSampleBufferDelegate {
  let session = AVCaptureSession()

  /** The session is running for the first time. */
  var onReady: (() -> Void)?
  var onFailure: ((String) -> Void)?
  /** The first frame from the lens just turned to. */
  var onTurned: (() -> Void)?

  private let sessionQueue = DispatchQueue(label: "noni.takecamera.session")
  private let dataQueue = DispatchQueue(label: "noni.takecamera.data")
  private let videoOutput = AVCaptureVideoDataOutput()
  private let audioOutput = AVCaptureAudioDataOutput()

  // sessionQueue
  private var videoInput: AVCaptureDeviceInput?
  private var hasMic = false
  private var configured = false
  private var position: AVCaptureDevice.Position = .front
  private var zoom: Double = 0
  private var torch = false
  private var active = true

  // dataQueue
  private var take: Take?
  private var writer: AVAssetWriter?
  private var videoIn: AVAssetWriterInput?
  private var audioIn: AVAssetWriterInput?
  private var micReady = false
  private var awaitingTurn = false

  // MARK: Session

  func open() {
    sessionQueue.async { [self] in
      guard !configured else { return }
      session.beginConfiguration()
      if session.canSetSessionPreset(.hd1920x1080) {
        session.sessionPreset = .hd1920x1080
      } else {
        session.sessionPreset = .high
      }
      attachCamera()
      if let mic = AVCaptureDevice.default(for: .audio),
         let input = try? AVCaptureDeviceInput(device: mic),
         session.canAddInput(input) {
        session.addInput(input)
        hasMic = true
      }
      videoOutput.setSampleBufferDelegate(self, queue: dataQueue)
      if session.canAddOutput(videoOutput) {
        session.addOutput(videoOutput)
      }
      audioOutput.setSampleBufferDelegate(self, queue: dataQueue)
      if hasMic && session.canAddOutput(audioOutput) {
        session.addOutput(audioOutput)
      } else {
        hasMic = false
      }
      orient()
      session.commitConfiguration()
      configured = true
      let mic = hasMic
      dataQueue.sync { micReady = mic }
      guard videoInput != nil else { return }
      if active {
        session.startRunning()
      }
      applyZoom()
      applyTorch()
      onReady?()
    }
  }

  func close() {
    stop()
    sessionQueue.async { [self] in
      if session.isRunning {
        session.stopRunning()
      }
    }
  }

  func setActive(_ on: Bool) {
    sessionQueue.async { [self] in
      guard active != on else { return }
      active = on
      guard configured, videoInput != nil else { return }
      if on {
        if !session.isRunning { session.startRunning() }
        applyTorch()
      } else if session.isRunning {
        session.stopRunning()
      }
    }
  }

  /** Turn the camera. A take in progress keeps writing through it. */
  func setPosition(_ next: AVCaptureDevice.Position) {
    sessionQueue.async { [self] in
      guard position != next else { return }
      position = next
      guard configured else { return }
      session.beginConfiguration()
      attachCamera()
      orient()
      session.commitConfiguration()
      // Frames of the old lens already handed over are through by the time this runs.
      dataQueue.sync { awaitingTurn = true }
      applyZoom()
      applyTorch()
    }
  }

  func setZoom(_ value: Double) {
    sessionQueue.async { [self] in
      zoom = max(0, min(1, value))
      applyZoom()
    }
  }

  func setTorch(_ on: Bool) {
    sessionQueue.async { [self] in
      torch = on
      applyTorch()
    }
  }

  /** Inside a configuration: the lens for `position` in place of the one attached. */
  private func attachCamera() {
    guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position)
      ?? AVCaptureDevice.default(for: .video) else {
      onFailure?("No camera on this device")
      return
    }
    do {
      let input = try AVCaptureDeviceInput(device: device)
      let old = videoInput
      if let old {
        session.removeInput(old)
        videoInput = nil
      }
      // A lens that cannot do 1080p takes the best it has; the writer keeps the take's size.
      if !session.canAddInput(input) {
        session.sessionPreset = .high
      }
      if session.canAddInput(input) {
        session.addInput(input)
        videoInput = input
      } else if let old, session.canAddInput(old) {
        session.addInput(old)
        videoInput = old
      }
    } catch {
      onFailure?(error.localizedDescription)
    }
  }

  /** Frames arrive upright, 9:16, the front camera mirrored like the preview. */
  private func orient() {
    guard let connection = videoOutput.connection(with: .video) else { return }
    if connection.isVideoOrientationSupported {
      connection.videoOrientation = .portrait
    }
    if connection.isVideoMirroringSupported {
      connection.automaticallyAdjustsVideoMirroring = false
      connection.isVideoMirrored = videoInput?.device.position == .front
    }
    #if os(iOS)
    // Stabilisation crops the picture in past what the frame shows.
    if connection.isVideoStabilizationSupported {
      connection.preferredVideoStabilizationMode = .off
    }
    #endif
  }

  private func applyZoom() {
    #if os(iOS)
    guard let device = videoInput?.device else { return }
    do {
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      let top = max(1, device.activeFormat.videoMaxZoomFactor)
      device.videoZoomFactor = max(1, min(top, CGFloat(pow(Double(top), zoom))))
    } catch {
      // The zoom stays where it was.
    }
    #endif
  }

  private func applyTorch() {
    guard let device = videoInput?.device, device.hasTorch else { return }
    let mode: AVCaptureDevice.TorchMode = torch && device.position == .back ? .on : .off
    guard device.torchMode != mode, device.isTorchModeSupported(mode) else { return }
    do {
      try device.lockForConfiguration()
      device.torchMode = mode
      device.unlockForConfiguration()
    } catch {
      // No light this time.
    }
  }

  // MARK: Takes

  /** Start a take. `done` is called once, when the take is stopped and its file is closed, or when it fails. */
  func record(to url: URL, bitrate: Int, done: @escaping (Result<URL, Error>) -> Void) {
    dataQueue.async { [self] in
      guard take == nil else {
        done(.failure(TakeError("Already recording")))
        return
      }
      take = Take(url: url, bitrate: bitrate, done: done)
    }
  }

  func stop() {
    dataQueue.async { [self] in
      finish(nil)
    }
  }

  func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    let isVideo = output === videoOutput
    if isVideo && awaitingTurn {
      awaitingTurn = false
      onTurned?()
    }
    guard let take, CMSampleBufferDataIsReady(sampleBuffer) else { return }
    if writer == nil {
      // The take begins on a picture, never on sound alone.
      guard isVideo else { return }
      do {
        try begin(take, first: sampleBuffer)
      } catch {
        finish(error)
        return
      }
    }
    guard let writer else { return }
    guard writer.status == .writing else {
      if writer.status == .failed {
        finish(writer.error ?? TakeError("Recording failed"))
      }
      return
    }
    if isVideo {
      if let videoIn, videoIn.isReadyForMoreMediaData {
        videoIn.append(sampleBuffer)
      }
    } else if let audioIn, audioIn.isReadyForMoreMediaData {
      audioIn.append(sampleBuffer)
    }
  }

  private func begin(_ take: Take, first: CMSampleBuffer) throws {
    try? FileManager.default.removeItem(at: take.url)
    let writer = try AVAssetWriter(outputURL: take.url, fileType: .mov)

    var width = 1080
    var height = 1920
    if let format = CMSampleBufferGetFormatDescription(first) {
      let size = CMVideoFormatDescriptionGetDimensions(format)
      if size.width > 0 && size.height > 0 {
        width = Int(size.width)
        height = Int(size.height)
      }
    }
    var video: [String: Any] = videoOutput.recommendedVideoSettings(forVideoCodecType: .h264, assetWriterOutputFileType: .mov) ?? [:]
    video[AVVideoCodecKey] = AVVideoCodecType.h264
    video[AVVideoWidthKey] = width
    video[AVVideoHeightKey] = height
    // The other lens may hand over another size: it fills the take's frame.
    video[AVVideoScalingModeKey] = AVVideoScalingModeResizeAspectFill
    var compression = video[AVVideoCompressionPropertiesKey] as? [String: Any] ?? [:]
    compression[AVVideoAverageBitRateKey] = take.bitrate
    video[AVVideoCompressionPropertiesKey] = compression

    let videoIn = AVAssetWriterInput(mediaType: .video, outputSettings: video)
    videoIn.expectsMediaDataInRealTime = true
    guard writer.canAdd(videoIn) else { throw TakeError("Recording could not start") }
    writer.add(videoIn)

    var audioIn: AVAssetWriterInput?
    if micReady {
      let sound: [String: Any] = [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVSampleRateKey: 44_100,
        AVNumberOfChannelsKey: 1,
        AVEncoderBitRateKey: 128_000,
      ]
      let input = AVAssetWriterInput(mediaType: .audio, outputSettings: sound)
      input.expectsMediaDataInRealTime = true
      if writer.canAdd(input) {
        writer.add(input)
        audioIn = input
      }
    }

    guard writer.startWriting() else { throw writer.error ?? TakeError("Recording could not start") }
    writer.startSession(atSourceTime: CMSampleBufferGetPresentationTimeStamp(first))
    self.writer = writer
    self.videoIn = videoIn
    self.audioIn = audioIn
  }

  /** dataQueue. Close the take in hand: with `failure` it is reported as failed, else its file is finished. */
  private func finish(_ failure: Error?) {
    guard let take else { return }
    let writer = self.writer
    let videoIn = self.videoIn
    let audioIn = self.audioIn
    self.take = nil
    self.writer = nil
    self.videoIn = nil
    self.audioIn = nil
    if let failure {
      writer?.cancelWriting()
      take.done(.failure(failure))
      return
    }
    guard let writer, writer.status == .writing else {
      take.done(.failure(writer?.error ?? TakeError("Nothing was recorded")))
      return
    }
    videoIn?.markAsFinished()
    audioIn?.markAsFinished()
    writer.finishWriting {
      if writer.status == .completed {
        take.done(.success(take.url))
      } else {
        take.done(.failure(writer.error ?? TakeError("Recording failed")))
      }
    }
  }
}
