import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('dist', { recursive: true });

await build({
  entryPoints: ['src/app.ts', 'src/background.ts'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'chrome120',
  outdir: 'dist',
});

for (const file of ['manifest.json', 'app.html', 'styles.css']) {
  copyFileSync(file, `dist/${file}`);
}
