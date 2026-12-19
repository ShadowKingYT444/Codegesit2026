// npm run smoke: bundle the app like the Forge CLI (webpack + babel, as @forge/bundler 7.4.0) and run the bundle on
// a fake Forge runtime (test/smoke/harness.cjs). No Atlassian account needed.
// The bundler is not an app dependency: on first run it is installed into test/.cache/bundler (gitignored), or set
// FORGE_SMOKE_DEPS to a folder whose node_modules already has webpack, babel-loader and the babel plugins.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const deps = process.env.FORGE_SMOKE_DEPS || path.join(root, 'test/.cache/bundler');
const out = path.join(root, 'test/.cache/smoke-out');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root, ...opts });

if (!existsSync(path.join(deps, 'node_modules/webpack'))) {
  console.log(`installing the bundler into ${deps} (one time)`);
  mkdirSync(deps, { recursive: true });
  writeFileSync(path.join(deps, 'package.json'), JSON.stringify({
    name: 'ride-along-smoke-bundler', private: true,
    // the same versions @forge/bundler 7.4.0 declares
    dependencies: {
      webpack: '5.109.2', 'babel-loader': '^10.1.1', '@babel/core': '^7.29.7',
      '@babel/plugin-transform-numeric-separator': '^7.29.7', '@babel/plugin-transform-class-static-block': '^7.29.7',
      '@babel/plugin-transform-class-properties': '^7.29.7', '@babel/plugin-transform-optional-chaining': '^7.29.7',
    },
  }, null, 2));
  run('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: deps });
}
if (!existsSync(path.join(root, 'node_modules/@forge/api'))) run('npm', ['ci', '--no-audit', '--no-fund']);
run(process.execPath, [path.join(root, 'test/smoke/build.cjs'), root, deps, out]);
const harness = [ '--no-warnings', path.join(root, 'test/smoke/harness.cjs'), path.join(out, 'index.cjs')];
const baseEnv = { ...process.env, LLM_PROVIDER: '', LLM_API_KEY: '' };
run(process.execPath, harness, { env: baseEnv }); // Forge LLMs (default)
// the free-key path: an OpenAI-compatible API through @forge/api fetch (fake key, fake API)
run(process.execPath, harness, { env: { ...baseEnv, LLM_PROVIDER: 'groq', LLM_API_KEY: 'smoke-test-key' } });
run(process.execPath, harness, { env: { ...baseEnv, LLM_PROVIDER: 'gemini', LLM_API_KEY: 'smoke-test-key' } });
