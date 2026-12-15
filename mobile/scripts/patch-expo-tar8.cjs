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
  throw new Error('Could not locate extractNpmTarballAsync in the installed Expo CLI; refusing an unsafe patch.');
}
const functionEnd = source.indexOf('return hash.digest', functionStart);
if (functionEnd < 0) {
  throw new Error('Could not locate the end of Expo CLI tar extraction; refusing an unsafe patch.');
}

const body = source.slice(functionStart, functionEnd);
const pipelineStart = body.search(/await\s+pipeline\s*\(/);
if (pipelineStart < 0) {
  throw new Error('Could not locate the tar extraction pipeline inside extractNpmTarballAsync.');
}
const extractStart = body.slice(pipelineStart).search(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\.extract\s*\(\s*\{/);
if (extractStart < 0) {
  throw new Error('Could not locate the tar extract call inside extractNpmTarballAsync. Source excerpt: ' + body.slice(pipelineStart, pipelineStart + 1400));
}
const absoluteExtractStart = pipelineStart + extractStart;
const prefix = body.slice(0, absoluteExtractStart);
const callMatch = body.slice(absoluteExtractStart).match(/^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\.extract\s*\(\s*\{/);
if (!callMatch) {
  throw new Error('Could not safely identify the Expo tar extract function.');
}
const extractCall = callMatch[1];
const openBrace = absoluteExtractStart + callMatch[0].lastIndexOf('{');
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
  throw new Error('Expo tar extraction call shape was unexpected; refusing an unsafe patch.');
}

const beforePipeline = prefix.replace(/await\s+pipeline\s*\(\s*stream\s*,\s*transformStream\s*,\s*$/, '');
if (beforePipeline === prefix) {
  throw new Error('Could not safely isolate the Expo pipeline arguments.');
}
const options = body.slice(openBrace + 1, objectEnd);
const replacement = beforePipeline +
  'const extraction = ' + extractCall + '({\n        input: transformStream,' + options +
  '}, fileList);\n  await pipeline(stream, transformStream);\n  await extraction;\n  ';
const patchedBody = replacement + body.slice(objectEnd + 1 + fileListMatch[0].length);
source = source.slice(0, functionStart) + patchedBody + source.slice(functionEnd);

fs.writeFileSync(cliFile, source);
console.log('Patched Expo SDK 54 tar extraction to use tar v8 input stream API.');
