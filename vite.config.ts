import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {defineConfig, type Plugin} from 'vite';

/** 제출 사이트가 HTML 하나만 가져가므로, 빌드한 JS·CSS를 index.html 안에 모두 넣는다. */
function inlineIntoSingleHtml(): Plugin {
  return {
    name: 'inline-into-single-html',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const page = bundle['index.html'];
      if (!page || page.type !== 'asset') return;
      let html = String(page.source);
      for (const [fileName, file] of Object.entries(bundle)) {
        if (file.type === 'chunk') {
          const code = file.code.replace(/<\/script/g, '<\\/script');
          html = html.replace(new RegExp(`<script[^>]*src="[^"]*${file.name}[^"]*"[^>]*></script>`), '')
            .replace('</body>', () => `<script type="module">${code}</script></body>`);
        } else if (fileName.endsWith('.css')) {
          html = html.replace(/<link rel="stylesheet"[^>]*href="[^"]*\.css"[^>]*>/, () => `<style>${file.source}</style>`);
        } else continue;
        delete bundle[fileName];
      }
      page.source = html;
    },
  };
}

export default defineConfig({plugins: [react(), tailwindcss(), inlineIntoSingleHtml()], base: './', build: {assetsInlineLimit: 200_000}});
