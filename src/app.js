const express = require('express');
const path = require('path');
const authRoutes = require('./routes/authRoutes');
const notesRoutes = require('./routes/notesRoutes');
const adminRoutes = require('./routes/adminRoutes');
const chatRoutes = require('./routes/chatRoutes');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

/**
 * Create and configure the Express application instance.
 */
function createApp() {
  const app = express();

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false }));

  // Lightweight request logger
  app.use((req, _res, next) => {
    console.log(`[HTTP] ${req.method} ${req.originalUrl}`);
    next();
  });

  // Serve optional interactive test console (uses Socket.IO's built-in client script)
  app.use(express.static(path.resolve(process.cwd(), 'public')));

  // Health & API overview endpoint
  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      success: true,
      service: 'Secure Connect and Communication Platform',
      status: 'healthy',
      timestamp: new Date().toISOString(),
    });
  });

  // Mount feature routers
  app.use('/api/auth', authRoutes);
  app.use('/api/notes', notesRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/chat', chatRoutes);

  // 404 & error handling
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = {
  createApp,
};
