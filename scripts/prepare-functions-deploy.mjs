import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const functionsDir = path.join(rootDir, 'functions');
const deployDir = path.join(functionsDir, 'deploy');
const sharedDistDir = path.join(rootDir, 'packages', 'shared', 'dist');
const functionsLibDir = path.join(functionsDir, 'lib');

await rm(deployDir, { recursive: true, force: true });
await mkdir(deployDir, { recursive: true });

const functionsPackage = JSON.parse(
  await readFile(path.join(functionsDir, 'package.json'), 'utf8')
);
const sharedPackage = JSON.parse(
  await readFile(path.join(rootDir, 'packages', 'shared', 'package.json'), 'utf8')
);

await cp(functionsLibDir, path.join(deployDir, 'lib'), { recursive: true });
await cp(sharedDistDir, path.join(deployDir, 'shared', 'dist'), { recursive: true });
await writeFile(
  path.join(deployDir, 'shared', 'package.json'),
  `${JSON.stringify(sharedPackage, null, 2)}\n`
);

const deployPackage = {
  name: functionsPackage.name,
  version: functionsPackage.version,
  private: true,
  main: functionsPackage.main,
  engines: functionsPackage.engines,
  dependencies: {
    ...functionsPackage.dependencies,
    '@archers-legion/shared': 'file:./shared',
  },
};

await writeFile(
  path.join(deployDir, 'package.json'),
  `${JSON.stringify(deployPackage, null, 2)}\n`
);

console.log('Prepared self-contained Functions deployment source in functions/deploy.');
