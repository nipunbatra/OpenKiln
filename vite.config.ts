import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `vite build` writes a static site with relative paths, so it works under any
// GitHub Pages sub-path. `--mode single` inlines the application into one HTML
// file, without the progress page.
export default defineConfig(({ mode }) => {
  const single = mode === 'single';
  return {
    base: './',
    publicDir: single ? false : 'public',
    plugins: single ? [viteSingleFile()] : [],
    build: {
      outDir: single ? 'dist-single' : 'dist',
      chunkSizeWarningLimit: 1500,
      ...(single ? {} : { rollupOptions: { input: { main: 'index.html', progress: 'progress.html' } } }),
    },
  };
});
