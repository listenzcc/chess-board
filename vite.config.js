import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    rollupOptions: {
      input: {
        main: 'index.html',
        graph: 'graph/index.html',
        analysis: 'graph/analysis/index.html'
      }
    }
  },
  server: {
    host: '0.0.0.0',
    port: 5173
  }
})
