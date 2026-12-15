const fs = require('node:fs');
const path = require('node:path');

const cliFile = path.join(__dirname, '..', 'node_modules', 'expo', 'node_modules', '@expo', 'cli', 'build', 'src', 'utils', 'npm.js');
if (!fs.existsSync(cliFile)) {
  throw new Error('Expo CLI npm.js was not found; refusing to skip the tar v8 compatibility patch.');
}

let source = fs.readFileSync(cliFile, 'utf8');
if (source.includes('input: transformStream')) {
  console.log('Expo tar v8 compatibility patch already applied.');
  process.exit(0);
}

const startPattern = /await pipeline\(\s*stream,\s*transformStream,\s*((?:\(0,\s*tar_1\.extract\)|tarExtract))\(\s*\{\s*/;
if (!startPattern.test(source)) {
  const fn = source.indexOf('extractNpmTarballAsync');\n  throw new Error('Expo CLI tar extraction start did not match. Source excerpt: ' + source.slice(fn, fn + 2200));
}
source = source.replace(startPattern, (_match, extractCall) =>
  'const extraction = ' + extractCall + '({\n        input: transformStream,\n'
);

const endPattern = /(\n\s*fileList\s*\n\s*\)\s*\n\s*\);)/;
if (!endPattern.test(source)) {
  throw new Error('Expo CLI tar extraction end did not match; refusing an unsafe patch.');
}
source = source.replace(endPattern, '\n      fileList\n    );\n  await pipeline(stream, transformStream);\n  await extraction;');

fs.writeFileSync(cliFile, source);
console.log('Patched Expo SDK 54 to pass the template stream through tar v8 input API.');
