const fs = require('node:fs');
const path = require('node:path');

const projectRoot = process.cwd();
const appRoot = path.join(projectRoot, 'app');
const outputDirectory = path.join(projectRoot, '.expo', 'types');

// Use the generators shipped with the pinned Expo Router version, without
// starting Metro. This mirrors Expo Router's route-context setup.
process.env.EXPO_ROUTER_APP_ROOT = appRoot;
const context = require('expo-router/build/testing-library/require-context-ponyfill').default(
  appRoot,
  true,
  require('expo-router/_ctx-shared').EXPO_ROUTER_CTX_IGNORE
);
const routeFiles = context.keys().sort();
context.keys = () => routeFiles;

const expoRouterPackage = path.dirname(require.resolve('expo-router/package.json'));
const routeTypesGenerator = require(
  require.resolve('@expo/router-server/build/typed-routes/generate', {
    paths: [expoRouterPackage],
  })
);
const declarations = routeTypesGenerator.getTypedRoutesDeclarationFile(context);

if (!declarations) {
  throw new Error('Expo Router did not generate typed route declarations');
}

fs.mkdirSync(outputDirectory, { recursive: true });
fs.writeFileSync(path.join(outputDirectory, 'router.d.ts'), declarations);
