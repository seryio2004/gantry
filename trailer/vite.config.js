import { defineConfig } from 'vite';
export default defineConfig({ server: { port: 5199, strictPort: true, host: '127.0.0.1', fs: { allow: ['..', '/home/sk/services/visor-3d/node_modules'] } }, resolve: { dedupe: ['three'] } });
