import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

function readAdminVersion(): string {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf-8')
    );
    return typeof pkg.version === 'string' && pkg.version ? pkg.version : '1.1.0';
  } catch {
    return '1.1.0';
  }
}

const ADMIN_APP_VERSION = readAdminVersion();
const ADMIN_BUILT_AT = new Date().toISOString();
const ADMIN_BUILD_ID =
  process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 8) ||
  process.env.GITHUB_SHA?.slice(0, 8) ||
  `${ADMIN_APP_VERSION}-${Date.now().toString(36)}`;

function adminVersionManifestPlugin() {
  const buildManifest = () =>
    JSON.stringify(
      {
        version: ADMIN_APP_VERSION,
        buildId: ADMIN_BUILD_ID,
        builtAt: ADMIN_BUILT_AT,
        app: 'admin',
      },
      null,
      2
    );

  return {
    name: 'dovi-admin-version-manifest',
    writeBundle(options: any) {
      const outDir = options?.dir || path.resolve(import.meta.dirname, 'dist');
      try {
        fs.mkdirSync(outDir, { recursive: true });
        fs.writeFileSync(path.join(outDir, 'version.json'), buildManifest(), 'utf-8');
      } catch (err) {
        console.warn('[dovi-admin-version-manifest] Failed to write dist/version.json:', err);
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), adminVersionManifestPlugin()],
  define: {
    __DOVI_APP_VERSION__: JSON.stringify(ADMIN_APP_VERSION),
    __DOVI_BUILD_ID__: JSON.stringify(ADMIN_BUILD_ID),
    __DOVI_BUILT_AT__: JSON.stringify(ADMIN_BUILT_AT),
  },
  resolve: {
    alias: {
      '@': `${import.meta.dirname}/src`,
      '@/api': `${import.meta.dirname}/src/api`,
      '@/components': `${import.meta.dirname}/src/components`,
      '@/contexts': `${import.meta.dirname}/src/contexts`,
      '@/hooks': `${import.meta.dirname}/src/hooks`,
      '@/pages': `${import.meta.dirname}/src/pages`,
      '@/types': `${import.meta.dirname}/src/types`,
      '@/utils': `${import.meta.dirname}/src/utils`,
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/r2-media': {
        target: 'https://dovi-2-0-backend.onrender.com',
        changeOrigin: true,
        secure: true,
        rewrite: (reqPath: string) => reqPath.replace(/^\/r2-media/, '/api/v1/media/r2'),
      },
    },
  },
  build: {
    sourcemap: false,
  },
});
