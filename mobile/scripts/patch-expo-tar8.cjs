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

const functionStart = source.search(/(?:async\s+)?function\s+extractNpmTarballAsync\s*\(/);
if (functionStart < 0) {
  throw new Error('Could not locate extractNpmTarballAsync in the installed Expo CLI.');
}
const functionEnd = source.indexOf('return hash.digest', functionStart);
if (functionEnd < 0) {
  throw new Error('Could not locate the end of Expo CLI tar extraction.');
}

const body = source.slice(functionStart, functionEnd);
const pipelineStart = body.search(/await\s+pipeline\s*\(/);
if (pipelineStart < 0) {
  throw new Error('Could not locate the tar extraction pipeline.');
}

const tail = body.slice(pipelineStart);
const callMatch = tail.match(/(\(0,\s*_tar\(\)\.extract\))\s*\(\s*\{/);
if (!callMatch) {
  throw new Error('Unsupported Expo tar extraction call: ' + tail.slice(0, 700));
}
const extractCall = callMatch[1];
const openBrace = pipelineStart + callMatch[0].lastIndexOf('{');
let depth = 0;
let objectEnd = -1;
for (let i = openBrace; i < body.length; i++) {
  if (body[i] === '{') depth++;
  else if (body[i] === '}' && --depth === 0) {
    objectEnd = i;
    break;
  }
}
if (objectEnd < 0) {
  throw new Error('Could not safely find the Expo tar options object boundary.');
}
const afterOptions = body.slice(objectEnd + 1);
const fileListMatch = afterOptions.match(/^\s*,\s*fileList\s*\)\s*\)\s*;/);
if (!fileListMatch) {
  throw new Error('Expo tar extraction call shape was unexpected: ' + afterOptions.slice(0, 120));
}

const options = body.slice(openBrace + 1, objectEnd);
const replacement =
  'await Promise.all([pipeline(stream, transformStream), ' +
  extractCall +
  '({\n        input: transformStream,' +
  options +
  '}, fileList)]);';
const patchedBody =
  body.slice(0, pipelineStart) +
  replacement +
  body.slice(objectEnd + 1 + fileListMatch[0].length);

source = source.slice(0, functionStart) + patchedBody + source.slice(functionEnd);
fs.writeFileSync(cliFile, source);
console.log('Patched Expo SDK 54 tar extraction for tar v8 input streams.');
