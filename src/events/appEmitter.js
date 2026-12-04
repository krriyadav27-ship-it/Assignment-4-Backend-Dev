const { EventEmitter } = require('events');

/**
 * Domain event constants used across the application.
 */
const EVENTS = Object.freeze({
  USER_REGISTERED: 'user:registered',
  USER_LOGGED_IN: 'user:loggedIn',
  AUTH_FAILED: 'auth:failed',
  AUTH_UNAUTHORIZED: 'auth:unauthorized',
  AUTH_FORBIDDEN: 'auth:forbidden',
  NOTE_CREATED: 'note:created',
  NOTE_UPDATED: 'note:updated',
  NOTE_DELETED: 'note:deleted',
  CHAT_USER_CONNECTED: 'chat:userConnected',
  CHAT_USER_DISCONNECTED: 'chat:userDisconnected',
  CHAT_MESSAGE_SENT: 'chat:messageSent',
});

/**
 * Application-wide EventEmitter for decoupled event-driven workflows
 * such as audit logging and real-time notifications.
 */
class AppEventEmitter extends EventEmitter {}

const appEmitter = new AppEventEmitter();

module.exports = {
  appEmitter,
  EVENTS,
};
