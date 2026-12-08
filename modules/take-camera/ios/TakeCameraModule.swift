import ExpoModulesCore

public class TakeCameraModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TakeCamera")

    View(TakeCameraView.self) {
      Events("onReady", "onError")

      Prop("facing") { (view: TakeCameraView, facing: String) in
        view.facing = facing
      }

      Prop("zoom") { (view: TakeCameraView, zoom: Double) in
        view.zoom = zoom
      }

      Prop("torch") { (view: TakeCameraView, torch: Bool) in
        view.torch = torch
      }

      Prop("active") { (view: TakeCameraView, active: Bool) in
        view.active = active
      }

      Prop("bitrate") { (view: TakeCameraView, bitrate: Int) in
        view.bitrate = bitrate
      }

      OnViewDidUpdateProps { (view: TakeCameraView) in
        view.openIfNeeded()
      }

      // Resolves when the take is stopped and its file is closed.
      AsyncFunction("record") { (view: TakeCameraView, promise: Promise) in
        view.record(promise: promise)
      }

      AsyncFunction("stop") { (view: TakeCameraView) in
        view.stop()
      }
    }
  }
}
