// Relative paths, so the dist folder works from any place on a web server.
export default { base: './', worker: { format: 'es' }, build: { target: 'es2022', chunkSizeWarningLimit: 4000 } };
