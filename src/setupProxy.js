// Dev server only: forwards API calls and websockets to the backend.
const { createProxyMiddleware } = require('http-proxy-middleware');

const target = `http://localhost:${process.env.API_PORT || 5050}`;

module.exports = (app) => {
  app.use(createProxyMiddleware('/api', { target, logLevel: 'warn' }));
  app.use(createProxyMiddleware('/socket.io', { target, ws: true, logLevel: 'warn' }));
};
