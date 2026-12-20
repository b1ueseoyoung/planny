const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const coreRoot = path.resolve(projectRoot, "../../packages/core");
const sharedLibRoot = path.resolve(projectRoot, "../../src/lib");
const sharedStoreFile = path.resolve(sharedLibRoot, "store.tsx");
const mobileOrigin = path.join(projectRoot, "package.json");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(projectRoot);

// 모노레포 공용 로직(@planny/core)과 공용 스토어(src/lib/store.tsx)를 Metro가 감시하게 한다.
config.watchFolders = [coreRoot, sharedLibRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules")];

const defaultResolveRequest = config.resolver.resolveRequest;
const runResolve = (context, moduleName, platform) =>
  defaultResolveRequest
    ? defaultResolveRequest(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "@planny/store") {
    return { type: "sourceFile", filePath: sharedStoreFile };
  }
  // 앱 바깥(src/lib/store.tsx, packages/core)에서 온 bare import(react, @planny/core 등)는
  // 루트(웹 React 19.3.1) 대신 앱(React 19.3.0)의 node_modules 기준으로 해석한다.
  const isBareImport = !moduleName.startsWith(".") && !path.isAbsolute(moduleName);
  const isFromOutsideMobile =
    context.originModulePath && !context.originModulePath.startsWith(projectRoot + path.sep);
  if (isBareImport && (isFromOutsideMobile || moduleName === "react" || moduleName.startsWith("react/"))) {
    return runResolve({ ...context, originModulePath: mobileOrigin }, moduleName, platform);
  }
  return runResolve(context, moduleName, platform);
};

module.exports = config;
