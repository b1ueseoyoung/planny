const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const coreRoot = path.resolve(projectRoot, "../../packages/core");
const sharedLibRoot = path.resolve(projectRoot, "../../src/lib");
const sharedStoreFile = path.resolve(sharedLibRoot, "store.tsx");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(projectRoot);

// 모노레포 공용 로직(@planny/core)과 공용 스토어(src/lib/store.tsx)를 Metro가 감시하게 한다.
config.watchFolders = [coreRoot, sharedLibRoot];
// 루트(웹 React 19.3.1)의 node_modules를 타지 않고 항상 앱(React 19.3.0)의 node_modules만 쓰도록 고정한다.
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules")];
config.resolver.disableHierarchicalLookup = true;

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "@planny/store") {
    return { type: "sourceFile", filePath: sharedStoreFile };
  }
  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
