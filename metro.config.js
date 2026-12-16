// Metro config: expo-sqlite on web needs .wasm assets and cross-origin isolation
// (SharedArrayBuffer). Native builds are unaffected.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// The backend in server/ is a separate Node project; keep it out of the app bundle and watcher.
const serverDir = new RegExp(`^${path.join(__dirname, 'server').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\/].*`);
config.resolver.blockList = [...[].concat(config.resolver.blockList ?? []), serverDir];

if (!config.resolver.assetExts.includes('wasm')) {
  config.resolver.assetExts.push('wasm');
}

const enhanceMiddleware = config.server.enhanceMiddleware;
config.server.enhanceMiddleware = (middleware, metroServer) => {
  const enhanced = enhanceMiddleware ? enhanceMiddleware(middleware, metroServer) : middleware;
  return (req, res, next) => {
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    return enhanced(req, res, next);
  };
};

module.exports = config;
