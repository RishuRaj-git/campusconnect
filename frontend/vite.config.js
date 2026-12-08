import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { host: '0.0.0.0', port: 3000, proxy: { '/api': 'http://localhost:5000', '/uploads': 'http://localhost:5000' } },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-net': ['axios', 'socket.io-client']
        }
      }
    }
  }
});
