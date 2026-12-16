const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The backend in server/ is a separate Node project; keep it out of the app bundle and watcher.
const serverDir = new RegExp(`^${path.join(__dirname, 'server').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\/].*`);
config.resolver.blockList = [...[].concat(config.resolver.blockList ?? []), serverDir];

module.exports = config;
