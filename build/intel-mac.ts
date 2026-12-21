import path from 'node:path';
import legacy from '@vitejs/plugin-legacy';
import type { Plugin } from 'postcss';
import presetEnv from 'postcss-preset-env';

// Big Sur's system WKWebView can remain on WebKit 611 even with Safari 16 installed.
const browsers = ['safari >= 14.1'];

export function javascript() {
  return legacy({
    modernTargets: browsers,
    renderLegacyChunks: false, // WebKit 611 already loads ES modules.
    modernPolyfills: true,
    // Detection only covers what the current dependencies use. Always ship the
    // APIs the release check relies on, so a dependency update cannot drop one.
    additionalModernPolyfills: [
      'core-js/modules/es.object.has-own.js',
      'core-js/modules/es.array.at.js',
      'core-js/modules/web.structured-clone.js',
      path.resolve(import.meta.dirname, 'random-uuid.js'),
    ],
  });
}

// Keep the theme dynamic. Preset Env cannot evaluate a color containing a CSS
// variable at build time. Mixing an opaque HSL token with transparent changes
// only its alpha. Tailwind emits a separate @supports override for newer WebKit.
const desktopFallbacks: Plugin = {
  postcssPlugin: 'crystal-webkit-fallbacks',
  OnceExit(root) {
    root.walkDecls((decl) => {
      const mix = /^color-mix\(in srgb,\s*hsl\(var\((--[\w-]+)\)\)\s+([\d.]+)%,\s*transparent\)$/.exec(decl.value);
      if (mix) decl.value = `hsl(var(${mix[1]}) / ${Number(mix[2]) / 100})`;

      // The desktop window has no collapsing browser chrome.
      if (decl.value.includes('dvh')) decl.value = decl.value.replace(/(\d)dvh\b/g, '$1vh');
    });
  },
};

export const css = {
  postcss: {
    // Run on Tailwind's generated rules before Vite hashes the assets. Preserve
    // cascade order and convert logical spacing across all components.
    plugins: [presetEnv({ browsers }), desktopFallbacks],
  },
};
