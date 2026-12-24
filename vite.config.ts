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
    chunkSizeWarningLimit: 3500, // the city map is one big list, and is all needed at once
    rollupOptions: {
      // The 3D engine and the map rarely change, so in files of their own they stay in a returning player's cache
      output: isSingle
        ? {}
        : {
            manualChunks(id: string): string | undefined {
              if (id.includes('/node_modules/three/')) return 'three';
              if (id.includes('/src/data/') && id.endsWith('.json')) return 'map';
              return undefined;
            },
          },
    },
  },
});
