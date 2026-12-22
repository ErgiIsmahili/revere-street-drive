import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const isSingle = process.env.SINGLEFILE === '1';

export default defineConfig({
  base: './',
  plugins: isSingle ? [viteSingleFile()] : [],
  assetsInclude: ['**/*.jpg', '**/*.jpeg', '**/*.webp', '**/*.png', '**/*.glb'],
  build: {
    target: 'es2022',
    assetsInlineLimit: isSingle ? 100_000_000 : 4096,
    cssCodeSplit: !isSingle,
  },
});
