import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'

// The build's version for error reports (src/services/errorReporting.js): the commit, plus "-dirty" for a build
// from uncommitted changes. Error Reporting groups and filters by it.
function appVersion() {
  try {
    const sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = execSync('git status --porcelain', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return dirty ? `${sha}-dirty` : sha;
  } catch {
    return `build-${new Date().toISOString().slice(0, 10)}`;
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion()),
  },
  server: {
    proxy: {
      '/api/pwhl': {
        target: 'https://lscluster.hockeytech.com/feed',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/pwhl/, '')
      }
    }
  }
})
