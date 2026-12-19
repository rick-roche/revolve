Pod::Spec.new do |s|
  s.name           = 'SonosDiscovery'
  s.version        = '0.1.0'
  s.summary        = 'Local Bonjour (_sonos._tcp) speaker discovery for Revolve'
  s.description    = 'Discovers Sonos speakers on the local Wi-Fi network via iOS Bonjour without requiring multicast entitlements.'
  s.author         = 'Revolve'
  s.homepage       = 'https://github.com/rick-roche/revolve'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
end
