const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

const { assignStylesValue, getAppThemeGroup } = AndroidConfig.Styles;

module.exports = (config) =>
  withAndroidStyles(config, (config) => {
    config.modResults = assignStylesValue(config.modResults, {
      add: true,
      name: 'android:statusBarColor',
      value: '@color/splashscreen_background',
      parent: getAppThemeGroup(),
    });
    return config;
  });
