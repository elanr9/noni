Pod::Spec.new do |s|
  s.name           = 'TakeCamera'
  s.version        = '1.0.0'
  s.summary        = 'The recording camera: one file per take, the lens can turn mid take.'
  s.description    = 'Local Expo module. A capture session written with AVAssetWriter, so the camera flips while a take keeps recording.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.license        = { :type => 'MIT' }
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
