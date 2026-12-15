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

const legacyPipeline = /await\s+pipeline\(stream,\s*transformStream,\s*\(0,\s*_tar\(\)\.extract\)\(\{([\s\S]*?)\},\s*fileList\)\);/g;
const matches = [...source.matchAll(legacyPipeline)];
if (matches.length !== 1) {
  throw new Error('Expected exactly one Expo tar v7 pipeline call; found ' + matches.length + '. ' +
    (matches[0] ? matches[0][0].slice(0, 500) : ''));
}

source = source.replace(
  legacyPipeline,
  'await Promise.all([pipeline(stream, transformStream), (0, _tar().extract)({ input: transformStream,$1}, fileList)]);'
);

if (!source.includes('input: transformStream')) {
  throw new Error('Expo tar v8 input-stream patch did not apply.');
}

fs.writeFileSync(cliFile, source);
console.log('Patched Expo SDK 54 tar extraction for tar v8 input streams.');
