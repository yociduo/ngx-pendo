#!/usr/bin/env node
/**
 * Minimal file copy helper used by the build scripts. Replaces the
 * `copyfiles` dev dependency so the dependency tree stays free of its
 * vulnerable `glob@7` transitive dependency.
 *
 * Usage:
 *   node scripts/copy-files.cjs <source> <destination> [--include=<glob> ...]
 *
 * Sources may be a single file or a directory. When no --include is given,
 * every file under the source directory is copied. Destination directories
 * are created as needed. Relative paths resolve from the repository root.
 */
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const includes = args.filter(arg => arg.startsWith('--include=')).map(arg => arg.slice('--include='.length));
const positional = args.filter(arg => !arg.startsWith('--include='));

if (positional.length !== 2) {
  console.error('usage: node scripts/copy-files.cjs <source> <destination> [--include=<glob> ...]');
  process.exit(1);
}

const [sourceArg, destinationArg] = positional;
const root = path.resolve(__dirname, '..');
const source = path.resolve(root, sourceArg);
const destination = path.resolve(root, destinationArg);

if (!fs.existsSync(source)) {
  console.error(`source does not exist: ${source}`);
  process.exit(1);
}

/** Escape regex metacharacters in a literal glob fragment. */
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Convert a simple glob (supporting * and **) to a RegExp. */
function globToRegExp(glob) {
  let pattern = '';
  for (let i = 0; i < glob.length; i += 1) {
    const char = glob[i];
    if (char === '*') {
      if (glob[i + 1] === '*') {
        // `**/` matches zero or more directory levels.
        if (glob[i + 2] === '/') {
          pattern += '(?:.*/)?';
          i += 2;
        } else {
          pattern += '.*';
          i += 1;
        }
      } else {
        pattern += '[^/]*';
      }
    } else if (char === '?') {
      pattern += '[^/]';
    } else {
      pattern += escapeRegex(char);
    }
  }
  return new RegExp(`^${pattern}$`);
}

const matchers = includes.map(globToRegExp);

function collectFiles(current, relative = '') {
  if (fs.statSync(current).isFile()) {
    return [relative || path.basename(current)];
  }
  const files = [];
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    const entryRelative = relative ? `${relative}/${entry.name}` : entry.name;
    const entryPath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(entryPath, entryRelative));
    } else if (entry.isFile()) {
      files.push(entryRelative);
    }
  }
  return files;
}

const files = collectFiles(source).filter(
  relative => matchers.length === 0 || matchers.some(matcher => matcher.test(relative))
);

const sourceIsFile = fs.statSync(source).isFile();

for (const relative of files) {
  const from = sourceIsFile ? source : path.join(source, relative);
  const to = sourceIsFile ? path.join(destination, path.basename(source)) : path.join(destination, relative);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  console.log(`copied ${path.relative(root, from)} -> ${path.relative(root, to)}`);
}

if (files.length === 0) {
  console.error('no files matched');
  process.exit(1);
}
