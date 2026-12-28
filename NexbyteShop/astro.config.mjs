import { defineConfig } from 'astro/config';
import { checkBuildEnv } from './scripts/build-env.mjs';
import { fileURLToPath } from 'node:url';
import react from '@astrojs/react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://nexbyteshop.web.app/',
  output: 'static',
  integrations: [react(), {
    name: 'nexbyte-build-env',
    hooks: {
      'astro:config:setup': ({ command, config }) => {
        if (command === 'build') checkBuildEnv(fileURLToPath(config.root), process.env.NEXBYTE_LOCAL_TEST === '1');
      }
    }
  }],
  vite: { plugins: [tailwindcss()] }
});
