// Bundle src/index.js the way the Forge CLI does (@forge/bundler 7.4.0: webpack 5, babel-loader, CommonJS output,
// node target). With "type": "module" in package.json, webpack treats src as strict ESM, so a default import of a
// CommonJS @forge/* package gives the exports object: the bug class this smoke test exists to catch.
// Usage: node test/smoke/build.cjs <appDir> <depsDir> <outDir>
const path = require('path');
const [app, deps, out] = process.argv.slice(2).map((p) => path.resolve(p));
const B = path.join(deps, 'node_modules') + path.sep;
const webpack = require(B + 'webpack');
const plugins = ['@babel/plugin-transform-numeric-separator', '@babel/plugin-transform-class-static-block', '@babel/plugin-transform-class-properties', '@babel/plugin-transform-optional-chaining'];
const cfg = {
  entry: { index: path.join(app, 'src/index.js') }, mode: 'production', optimization: { minimize: false }, target: 'node18',
  output: { libraryTarget: 'commonjs', globalObject: 'this', filename: '[name].cjs', path: out },
  node: { __dirname: true }, performance: false,
  resolve: { extensions: ['.ts', '.tsx', '.js', '.jsx', '.json', '.cjs'], modules: [path.join(app, 'node_modules'), 'node_modules'] },
  resolveLoader: { modules: [B] },
  module: { rules: [
    { test: /\.jsx?$/, exclude: /node_modules/, use: [{ loader: 'babel-loader', options: { babelrc: false, configFile: false, plugins: plugins.map((p) => require.resolve(B + p)) } }] },
    { test: /\.m?js$/, resolve: { fullySpecified: false } },
  ] },
};
webpack(cfg, (err, stats) => {
  if (err) { console.error(err); process.exit(1); }
  const s = stats.toJson({ all: false, errors: true, warnings: true });
  for (const w of s.warnings || []) console.warn('webpack warning:', w.message.split('\n')[0]);
  if (stats.hasErrors()) { for (const e of s.errors) console.error('webpack error:', e.message); process.exit(1); }
  console.log(`bundled ${path.join(out, 'index.cjs')}`);
});
