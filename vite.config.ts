import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    host: '0.0.0.0',
    port: 4200,
    hmr: {
      host: process.env.VITE_HMR_HOST || 'localhost',
      port: 4200
    }
  }
})
