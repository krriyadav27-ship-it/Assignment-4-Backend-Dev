const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

/**
 * Validated application configuration loaded from environment variables.
 */
function loadConfig() {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.trim().length < 16) {
    throw new Error(
      'Missing or weak JWT_SECRET environment variable (minimum 16 characters required).'
    );
  }

  const port = Number.parseInt(process.env.PORT || '5000', 10);
  const saltRounds = Number.parseInt(process.env.BCRYPT_SALT_ROUNDS || '10', 10);

  if (Number.isNaN(port) || port <= 0) {
    throw new Error(`Invalid PORT value: "${process.env.PORT}"`);
  }

  if (Number.isNaN(saltRounds) || saltRounds < 4 || saltRounds > 15) {
    throw new Error(`Invalid BCRYPT_SALT_ROUNDS value: "${process.env.BCRYPT_SALT_ROUNDS}"`);
  }

  return {
    port,
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '2h',
    bcryptSaltRounds: saltRounds,
    dbPath: process.env.DB_PATH || './data/secure_connect.db',
  };
}

module.exports = loadConfig();
