import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const forbidden = ['src', 'providers', 'research', 'styles', 'LEFT'];
const required = ['frontend', 'backend', 'api', 'tests', 'docs', 'scripts', 'package.json', 'vite.config.js'];
const rootFiles = new Set(['.env.example', '.gitignore', 'AGENTS.md', 'LICENSE', 'MASTER_KEY.md', 'README.md', 'START_HERE.md', 'package.json', 'package-lock.json', 'requirements.txt', 'vercel.json', 'vite.config.js', 'index.html', 'terminal.html', 'backtest.html', 'paper.html', 'portfolio.html', 'maritime.html', 'skills-lock.json']);

const errors = [];
const hasFiles = (directory) => readdirSync(directory, { withFileTypes: true }).some((entry) => entry.isFile() || (entry.isDirectory() && hasFiles(join(directory, entry.name))));
for (const name of forbidden) {
  const path = join(root, name);
  if (existsSync(path) && hasFiles(path)) errors.push(`legacy directory contains files: ${name}/`);
}
for (const name of required) if (!existsSync(join(root, name))) errors.push(`required root entry missing: ${name}`);
for (const name of readdirSync(root, { withFileTypes: true })) {
  if (name.isFile() && !rootFiles.has(name.name) && !name.name.startsWith('.')) errors.push(`unexpected loose root file: ${name.name}`);
}
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('Repository structure is valid.');
