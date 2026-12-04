# Secure Connect and Communication Platform (Lab 4)

A modular Node.js & Express backend implementing stateless JWT authentication, bcrypt password hashing, Role-Based Access Control (RBAC), a protected Notes CRUD API, event-driven audit logging via Node.js `EventEmitter`, and JWT-authenticated real-time chat via Socket.IO.

## Tech Stack
- **Node.js** (`node:sqlite` for zero-dependency database persistence, `events` `EventEmitter`)
- **Express.js** (Routing, JSON middleware, error handling)
- **jsonwebtoken** (Stateless JWT generation and verification)
- **bcrypt** (Password hashing and verification)
- **dotenv** (Environment configuration)
- **socket.io** (Authenticated real-time, room-based chat & notifications)

## Setup & Run
1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables in `.env` (already provisioned; see `.env.example`):
   ```env
   PORT=5000
   JWT_SECRET=secure_connect_jwt_secret_key_change_in_production_2026
   JWT_EXPIRES_IN=2h
   BCRYPT_SALT_ROUNDS=10
   DB_PATH=./data/secure_connect.db
   ```
3. Start the server:
   ```bash
   npm start
   ```
4. Run automated end-to-end verification tests:
   ```bash
   npm test
   ```
5. (Optional) Open `http://localhost:5000` in your browser to use the interactive test console.

## REST API Endpoints

### Auth (`/api/auth`)
- `POST /api/auth/signup` — Register user (`{ name, email, password, role? }`), hashes password with `bcrypt`, returns JWT.
- `POST /api/auth/login` — Authenticate (`{ email, password }`), verifies hash, returns JWT.
- `GET /api/auth/me` — Protected: returns current authenticated user profile.

### Protected Notes (`/api/notes`) — Requires `Authorization: Bearer <token>`
- `POST /api/notes` — Create a note (`{ title, content, isPinned? }`)
- `GET /api/notes` — List authenticated user's notes (supports `?search=`)
- `GET /api/notes/:id` — Get single note (owner or admin)
- `PUT /api/notes/:id` — Update note (owner only)
- `DELETE /api/notes/:id` — Delete note (owner or admin)

### Admin RBAC (`/api/admin`) — Requires `admin` role
- `GET /api/admin/users` — List all users
- `PATCH /api/admin/users/:id/role` — Update user role (`user` / `admin`)
- `GET /api/admin/notes` — View all notes across users
- `GET /api/admin/audit-logs` — View `EventEmitter` audit trail

### Chat History (`/api/chat`) — Requires JWT
- `GET /api/chat/messages?room=general&limit=50` — Fetch persisted room chat messages

## Socket.IO Real-Time Events
- **Handshake Auth**: Pass JWT via `io({ auth: { token } })` or `Authorization: Bearer <token>`. Unauthenticated connections are rejected.
- **Client → Server**: `join_room`, `send_message`, `typing`, `stop_typing`
- **Server → Client**: `room_history`, `receive_message`, `online_users`, `user_joined`, `user_left`, `user_typing`, `notification`

## Deployment (Render)
Includes [`render.yaml`](render.yaml) and Node `>=22.13.0` in `package.json` for one-click deployment on Render:
- Deploy URL: `https://render.com/deploy?repo=https://github.com/krriyadav27-ship-it/Assignment-4-Backend-Dev`

