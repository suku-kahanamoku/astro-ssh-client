const usb = process.env.WORKSPACE_USB === '1';

module.exports = {
  name: 'Contabo Workspace',
  slug: 'astro-ssh-client',
  scheme: 'contabo-workspace',
  version: '0.1.0',
  platforms: ['android'],
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  android: { package: 'cz.suku.workspace', allowBackup: false },
  plugins: [
    'expo-router',
    'expo-speech-recognition',
    'expo-secure-store',
    ['expo-build-properties', {android: {usesCleartextTraffic: usb}}],
  ],
  extra: {usb},
};
