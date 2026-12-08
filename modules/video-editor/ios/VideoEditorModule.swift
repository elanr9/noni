import AVFoundation
import ExpoModulesCore
import UIKit

struct CropRecord: Record {
  @Field var scale: Double = 1
  @Field var x: Double = 0
  @Field var y: Double = 0
}

struct PieceRecord: Record {
  @Field var uri: String = ""
  @Field var inMs: Double = 0
  @Field var outMs: Double = 0
  @Field var speed: Double = 1
  @Field var muted: Bool = false
  @Field var crop: CropRecord? = nil
}

/// One cell of a block. `kind == "image"` cells carry no media on the native
/// side: they reserve their time in the composition and JS draws the picture.
struct CellRecord {
  var kind: String = "video"
  var uri: String = ""
  var inMs: Double = 0
  var outMs: Double = 0
  var speed: Double = 1
  var muted: Bool = false
  var crop: CropRecord? = nil

  var isVideo: Bool {
    kind == "video" && !uri.isEmpty
  }
}

struct BlockRecord {
  var layout: String = "single"
  var durationMs: Double = 0
  var cells: [CellRecord] = []
}

/// A sound mixed under the video: the file, where it starts in the track, and
/// the music and voice volumes (0...1). Loops to fit the video.
struct AudioRecord {
  var uri: String = ""
  var startMs: Double = 0
  var volume: Double = 1
  var voiceVolume: Double = 1
}

struct TimelineRecord: Record {
  @Field var pieces: [PieceRecord] = []

  var blocks: [BlockRecord] = []
  var isBlockTimeline = false
  var audio: AudioRecord? = nil

  var isEmpty: Bool {
    isBlockTimeline ? blocks.isEmpty : pieces.isEmpty
  }

  static func parse(_ raw: [String: Any]) throws -> TimelineRecord {
    if let blocks = raw["blocks"] as? [Any] {
      var record = try parseBlocks(blocks)
      record.audio = parseAudio(raw["audio"])
      return record
    }
    guard let pieces = raw["pieces"] as? [Any] else {
      throw VideoEditorException("timeline.pieces is missing")
    }
    var record = TimelineRecord()
    record.audio = parseAudio(raw["audio"])
    record.pieces = try pieces.map { entry in
      guard let dict = entry as? [String: Any], let uri = dict["uri"] as? String else {
        throw VideoEditorException("timeline piece is missing a uri")
      }
      var piece = PieceRecord()
      piece.uri = uri
      piece.inMs = number(dict["inMs"]) ?? 0
      piece.outMs = number(dict["outMs"]) ?? 0
      piece.speed = number(dict["speed"]) ?? 1
      piece.muted = (dict["muted"] as? Bool) ?? false
      piece.crop = parseCrop(dict["crop"])
      return piece
    }
    return record
  }

  private static func parseBlocks(_ blocks: [Any]) throws -> TimelineRecord {
    var record = TimelineRecord()
    record.isBlockTimeline = true
    record.blocks = try blocks.map { entry in
      guard let dict = entry as? [String: Any], let cells = dict["cells"] as? [Any] else {
        throw VideoEditorException("timeline block is missing cells")
      }
      var block = BlockRecord()
      block.layout = (dict["layout"] as? String) ?? "single"
      block.durationMs = number(dict["durationMs"]) ?? 0
      block.cells = cells.map { cellEntry in
        var cell = CellRecord()
        guard let cellDict = cellEntry as? [String: Any] else { return cell }
        cell.kind = (cellDict["kind"] as? String) ?? "video"
        cell.uri = (cellDict["uri"] as? String) ?? ""
        cell.inMs = number(cellDict["inMs"]) ?? 0
        cell.outMs = number(cellDict["outMs"]) ?? 0
        cell.speed = number(cellDict["speed"]) ?? 1
        cell.muted = (cellDict["muted"] as? Bool) ?? false
        cell.crop = parseCrop(cellDict["crop"])
        return cell
      }
      return block
    }
    return record
  }

  private static func parseAudio(_ value: Any?) -> AudioRecord? {
    guard let dict = value as? [String: Any], let uri = dict["uri"] as? String, !uri.isEmpty else { return nil }
    var audio = AudioRecord()
    audio.uri = uri
    audio.startMs = number(dict["startMs"]) ?? 0
    audio.volume = number(dict["volume"]) ?? 1
    audio.voiceVolume = number(dict["voiceVolume"]) ?? 1
    return audio
  }

  private static func parseCrop(_ value: Any?) -> CropRecord? {
    guard let crop = value as? [String: Any] else { return nil }
    var cropRecord = CropRecord()
    cropRecord.scale = number(crop["scale"]) ?? 1
    cropRecord.x = number(crop["x"]) ?? 0
    cropRecord.y = number(crop["y"]) ?? 0
    return cropRecord
  }

  private static func number(_ value: Any?) -> Double? {
    if let double = value as? Double { return double }
    if let int = value as? Int { return Double(int) }
    return nil
  }
}

internal func videoEditorCacheUrl(fileName: String) -> URL {
  let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
    ?? URL(fileURLWithPath: NSTemporaryDirectory())
  return directory.appendingPathComponent(fileName)
}

private final class ThumbnailBatch {
  var results: [String]
  var index = 0
  var lastSuccess = ""

  init(count: Int) {
    results = Array(repeating: "", count: count)
  }
}

private actor ExportCoordinator {
  private let cache = AssetCache()
  private var session: AVAssetExportSession?
  private var pending: Promise?
  private var generation = 0

  func start(timeline: TimelineRecord, promise: Promise) async {
    cancel()
    generation += 1
    let myGeneration = generation
    pending = promise

    let outputUrl = videoEditorCacheUrl(fileName: "video-editor-\(UUID().uuidString).mp4")
    do {
      let built = try await CompositionBuilder.build(timeline: timeline, cache: cache)
      guard myGeneration == generation else { return }

      guard let exportSession = AVAssetExportSession(
        asset: built.composition,
        presetName: AVAssetExportPresetHighestQuality
      ) else {
        throw VideoEditorException("Could not create export session")
      }
      exportSession.outputURL = outputUrl
      exportSession.outputFileType = .mp4
      exportSession.shouldOptimizeForNetworkUse = true
      exportSession.videoComposition = built.videoComposition
      exportSession.audioMix = built.audioMix
      session = exportSession

      await exportSession.export()
      guard myGeneration == generation else { return }
      session = nil
      pending = nil

      switch exportSession.status {
      case .completed:
        promise.resolve(["uri": outputUrl.absoluteString, "durationMs": built.durationMs])
      case .cancelled:
        try? FileManager.default.removeItem(at: outputUrl)
        promise.reject(VideoEditorException("Export was cancelled"))
      default:
        try? FileManager.default.removeItem(at: outputUrl)
        promise.reject(VideoEditorException(
          exportSession.error?.localizedDescription ?? "Unknown export error"
        ))
      }
    } catch {
      guard myGeneration == generation else { return }
      session = nil
      pending = nil
      promise.reject(VideoEditorException(videoEditorErrorMessage(error)))
    }
  }

  func cancel() {
    guard pending != nil || session != nil else { return }
    generation += 1
    session?.cancelExport()
    session = nil
    pending?.reject(VideoEditorException("Export was cancelled"))
    pending = nil
  }
}

public class VideoEditorModule: Module {
  private let exporter = ExportCoordinator()

  public func definition() -> ModuleDefinition {
    Name("VideoEditor")

    AsyncFunction("exportTimeline") { (raw: [String: Any], promise: Promise) in
      let timeline: TimelineRecord
      do {
        timeline = try TimelineRecord.parse(raw)
      } catch {
        promise.reject(VideoEditorException(videoEditorErrorMessage(error)))
        return
      }
      Task {
        await self.exporter.start(timeline: timeline, promise: promise)
      }
    }

    AsyncFunction("cancelExport") { (promise: Promise) in
      Task {
        await self.exporter.cancel()
        promise.resolve()
      }
    }

    AsyncFunction("thumbnails") { (uri: String, timesMs: [Double], height: Double, promise: Promise) in
      Task {
        do {
          let uris = try await Self.thumbnails(uri: uri, timesMs: timesMs, height: height)
          promise.resolve(uris)
        } catch let exception as Exception {
          promise.reject(exception)
        } catch {
          promise.reject(VideoEditorException(error.localizedDescription))
        }
      }
    }

    AsyncFunction("speechBounds") { (uri: String, promise: Promise) in
      Task {
        do {
          let bounds = try await SpeechAnalyzer.bounds(uri: uri)
          promise.resolve(bounds.dictionary)
        } catch let exception as Exception {
          promise.reject(exception)
        } catch {
          promise.reject(VideoEditorException(error.localizedDescription))
        }
      }
    }

    View(VideoEditorPreviewView.self) {
      Events("onTime", "onReady", "onEnd", "onError")

      // Parsed by hand: a Record that fails to convert is dropped silently by
      // the prop setter, which left the preview black with no error. Parsing
      // here lets a bad timeline surface through onError instead.
      Prop("timeline") { (view: VideoEditorPreviewView, timeline: [String: Any]) in
        view.setTimeline(raw: timeline)
      }

      Prop("playing") { (view: VideoEditorPreviewView, playing: Bool) in
        view.playing = playing
      }

      Prop("rate") { (view: VideoEditorPreviewView, rate: Double) in
        view.rate = Float(max(0.25, min(4, rate)))
      }

      AsyncFunction("seekTo") { (view: VideoEditorPreviewView, positionMs: Double, precise: Bool) in
        view.seek(toMs: positionMs, precise: precise)
      }
    }
  }

  private static func thumbnails(uri: String, timesMs: [Double], height: Double) async throws -> [String] {
    guard !timesMs.isEmpty else { return [] }
    let asset = AVURLAsset(url: try AssetCache.url(from: uri))
    let duration = try await asset.load(.duration)
    let durationSeconds = duration.isNumeric ? max(duration.seconds, 0) : 0
    let maxHeight = height.isFinite && height > 0 ? height : 120

    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.maximumSize = CGSize(width: maxHeight * 4, height: maxHeight)
    let tolerance = CMTime(seconds: 0.25, preferredTimescale: 600)
    generator.requestedTimeToleranceBefore = tolerance
    generator.requestedTimeToleranceAfter = tolerance

    let times: [NSValue] = timesMs.map { ms in
      let seconds = ms.isFinite ? min(max(ms / 1000, 0), durationSeconds) : 0
      return NSValue(time: CMTime(seconds: seconds, preferredTimescale: 600))
    }
    let batchId = UUID().uuidString

    let batch = ThumbnailBatch(count: times.count)
    return await withCheckedContinuation { continuation in
      // The generator invokes this handler serially, in request order.
      generator.generateCGImagesAsynchronously(forTimes: times) { _, image, _, result, _ in
        guard batch.index < batch.results.count else { return }
        if result == .succeeded, let image {
          let url = videoEditorCacheUrl(fileName: "video-editor-thumb-\(batchId)-\(batch.index).jpg")
          if writeJpeg(image, to: url) {
            batch.lastSuccess = url.absoluteString
          }
        }
        batch.results[batch.index] = batch.lastSuccess
        batch.index += 1
        if batch.index == batch.results.count {
          continuation.resume(returning: batch.results)
        }
      }
    }
  }

  private static func writeJpeg(_ image: CGImage, to url: URL) -> Bool {
    guard let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.7) else {
      return false
    }
    return (try? data.write(to: url, options: .atomic)) != nil
  }
}
