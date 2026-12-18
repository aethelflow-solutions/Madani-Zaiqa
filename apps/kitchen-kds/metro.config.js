const path = require('node:path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');
const defaultConfig = getDefaultConfig(projectRoot);
const upstreamResolveRequest = defaultConfig.resolver?.resolveRequest;

const SINGLETON_PACKAGES = [
  'react',
  'react-native',
  'react-native-gesture-handler',
  'react-native-reanimated',
  'react-native-worklets',
];
const projectOrigin = path.join(projectRoot, 'package.json');

function isSingletonModule(moduleName) {
  return SINGLETON_PACKAGES.some(
    (pkg) => moduleName === pkg || moduleName.startsWith(`${pkg}/`),
  );
}

const config = {
  watchFolders: [monorepoRoot],
  resolver: {
    nodeModulesPaths: [
      path.resolve(projectRoot, 'node_modules'),
      path.resolve(monorepoRoot, 'node_modules'),
    ],
    disableHierarchicalLookup: false,
    extraNodeModules: {
      react: path.resolve(projectRoot, 'node_modules/react'),
      'react-native': path.resolve(projectRoot, 'node_modules/react-native'),
      'react-native-gesture-handler': path.resolve(projectRoot, 'node_modules/react-native-gesture-handler'),
      'react-native-reanimated': path.resolve(projectRoot, 'node_modules/react-native-reanimated'),
      'react-native-worklets': path.resolve(projectRoot, 'node_modules/react-native-worklets'),
    },
    resolveRequest: (context, moduleName, platform) => {
      const nextContext = isSingletonModule(moduleName)
        ? { ...context, originModulePath: projectOrigin }
        : context;
      if (upstreamResolveRequest) {
        return upstreamResolveRequest(nextContext, moduleName, platform);
      }
      return context.resolveRequest(nextContext, moduleName, platform);
    },
  },
};

module.exports = mergeConfig(defaultConfig, config);
