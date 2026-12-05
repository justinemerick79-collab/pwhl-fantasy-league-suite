import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { execSync } from 'node:child_process'

// Which build an error report came from (services/errorReporting.js): the commit, else the build time.
function appRelease() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return new Date().toISOString().slice(0, 16)
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_APP_RELEASE': JSON.stringify(appRelease()),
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
