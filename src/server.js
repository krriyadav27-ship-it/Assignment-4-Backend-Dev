const http = require('http');
const { Server } = require('socket.io');
const config = require('./config/env');
const { getDatabase, closeDatabase } = require('./config/database');
const { createApp } = require('./app');
const { registerListeners } = require('./events/registerListeners');
const { setupChatSocket } = require('./sockets/chatSocket');

/**
 * Start HTTP + Socket.IO server and initialize database & event listeners.
 */
function startServer(port = config.port) {
  // Initialize SQLite database schema on startup
  getDatabase();

  const app = createApp();
  const server = http.createServer(app);
  const io = new Server(server);

  registerListeners(io);
  setupChatSocket(io);

  server.listen(port, () => {
    console.log('====================================================');
    console.log(' Secure Connect & Communication Platform');
    console.log(` Server running on http://localhost:${port}`);
    console.log('====================================================');
  });

  const shutdown = () => {
    console.log('\n[SERVER] Shutting down gracefully...');
    io.close(() => {
      server.close(() => {
        closeDatabase();
        process.exit(0);
      });
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return { app, server, io };
}

if (require.main === module) {
  startServer();
}

module.exports = {
  startServer,
};
