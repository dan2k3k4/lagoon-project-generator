import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig, type Plugin} from 'vite';

// inline the (single, small) CSS bundle into index.html so it doesn't block first paint
const inlineCss = (): Plugin => ({
  name: 'inline-css',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, ctx) {
      for (const [file, asset] of Object.entries(ctx.bundle ?? {})) {
        if (asset.type !== 'asset' || !file.endsWith('.css')) continue;
        const link = new RegExp(`<link rel="stylesheet"[^>]*href="/${file}"[^>]*>`);
        if (!link.test(html)) continue;
        html = html.replace(link, () => `<style>${asset.source}</style>`);
        delete ctx.bundle![file];
      }
      return html;
    },
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), inlineCss()],
});
