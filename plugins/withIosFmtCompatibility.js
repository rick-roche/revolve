const { withPodfile } = require('expo/config-plugins');

const postInstallPatch = `
    fmt_header = File.join(installer.sandbox.root, 'fmt/include/fmt/base.h')
    if File.file?(fmt_header)
      content = File.read(fmt_header)
      old_condition = '#elif defined(__apple_build_version__) && __apple_build_version__ < 14000029L'
      new_condition = '#elif defined(__apple_build_version__) && (__apple_build_version__ < 14000029L || __apple_build_version__ >= 21000000L)'
      unless content.include?(new_condition)
        raise 'Unexpected fmt base.h; cannot apply Apple Clang compatibility patch' unless content.include?(old_condition)

        patched_content = content.sub(old_condition, new_condition)
        patched_header = "#{fmt_header}.tmp"
        File.write(patched_header, patched_content)
        File.rename(patched_header, fmt_header)
      end
    end`;

module.exports = (config) => withPodfile(config, (config) => {
  if (config.modResults.contents.includes("fmt_header = File.join(installer.sandbox.root, 'fmt/include/fmt/base.h')")) {
    return config;
  }
  const marker = /(\s*:ccache_enabled => ccache_enabled\?\(podfile_properties\),\n\s*\)\n)(\s*end\nend)\s*$/;
  if (!marker.test(config.modResults.contents)) {
    throw new Error('Unable to find React Native post_install hook for fmt compatibility patch.');
  }
  config.modResults.contents = config.modResults.contents.replace(marker, `$1${postInstallPatch}\n  $2`);
  return config;
});
