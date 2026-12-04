const assert = require('node:assert/strict');

// Use an isolated in-memory database for verification tests
process.env.DB_PATH = ':memory:';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_for_verification_2026';
process.env.BCRYPT_SALT_ROUNDS = '4'; // Faster hashing during test suite

const { startServer } = require('../src/server');
const { closeDatabase } = require('../src/config/database');

async function request(baseUrl, path, { method = 'GET', token = null, body = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

/**
 * Connect a Socket.IO v4 client over Node's built-in WebSocket (Engine.IO v4).
 */
function connectSocketIO(port, token, { expectReject = false } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/socket.io/?EIO=4&transport=websocket`);
    const events = [];
    let connected = false;

    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('Socket.IO handshake timed out'));
    }, 5000);

    ws.addEventListener('message', (evt) => {
      const msg = String(evt.data);

      // Engine.IO OPEN packet
      if (msg.startsWith('0')) {
        // Send Socket.IO CONNECT packet with auth token
        const authPayload = token ? JSON.stringify({ token }) : '';
        ws.send(`40${authPayload}`);
        return;
      }

      // Engine.IO PING -> PONG
      if (msg === '2') {
        ws.send('3');
        return;
      }

      // Socket.IO CONNECT ACK
      if (msg.startsWith('40')) {
        connected = true;
        clearTimeout(timer);
        if (expectReject) {
          ws.close();
          reject(new Error('Expected Socket.IO connection to be rejected, but it succeeded'));
        } else {
          resolve({ ws, events });
        }
        return;
      }

      // Socket.IO CONNECT ERROR
      if (msg.startsWith('44')) {
        clearTimeout(timer);
        const errPayload = JSON.parse(msg.slice(2));
        if (expectReject) {
          ws.close();
          resolve({ rejected: true, error: errPayload });
        } else {
          ws.close();
          reject(new Error(`Socket.IO connection error: ${errPayload.message}`));
        }
        return;
      }

      // Socket.IO EVENT packet (42["eventName", ...args])
      if (msg.startsWith('42')) {
        const parsed = JSON.parse(msg.slice(2));
        events.push({ event: parsed[0], payload: parsed[1] });
      }
    });

    ws.addEventListener('error', (err) => {
      if (!connected && !expectReject) {
        clearTimeout(timer);
        reject(err);
      }
    });
  });
}

function waitForSocketEvent(client, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      const found = client.events.find((e) => e.event === eventName);
      if (found) return resolve(found.payload);
      if (Date.now() - start > timeoutMs) {
        return reject(new Error(`Timed out waiting for socket event "${eventName}"`));
      }
      setTimeout(check, 25);
    };
    check();
  });
}

async function runTests() {
  const { server, io } = startServer(0); // Ephemeral port
  await new Promise((resolve) => {
    if (server.listening) return resolve();
    server.once('listening', resolve);
  });

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  let passed = 0;

  try {
    // 1. Health check
    const health = await request(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.success, true);
    passed += 1;

    // 2. Protected route blocked without token & with invalid token
    const noTokenNotes = await request(baseUrl, '/api/notes');
    assert.equal(noTokenNotes.status, 401);
    const badTokenNotes = await request(baseUrl, '/api/notes', { token: 'invalid.jwt.token' });
    assert.equal(badTokenNotes.status, 401);
    passed += 1;

    // 3. Signup regular user & duplicate email rejection
    const aliceSignup = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { name: 'Alice', email: 'alice@example.com', password: 'password123' },
    });
    assert.equal(aliceSignup.status, 201);
    assert.ok(aliceSignup.data.data.token);
    assert.equal(aliceSignup.data.data.user.role, 'user');
    assert.equal(aliceSignup.data.data.user.password_hash, undefined);

    const dupSignup = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { name: 'Alice2', email: 'alice@example.com', password: 'password123' },
    });
    assert.equal(dupSignup.status, 409);
    passed += 1;

    // 4. Login (valid + invalid password)
    const badLogin = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'wrongpassword' },
    });
    assert.equal(badLogin.status, 401);

    const aliceLogin = await request(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice@example.com', password: 'password123' },
    });
    assert.equal(aliceLogin.status, 200);
    const aliceToken = aliceLogin.data.data.token;
    assert.ok(aliceToken);

    const meRes = await request(baseUrl, '/api/auth/me', { token: aliceToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.data.user.email, 'alice@example.com');
    passed += 1;

    // 5. Signup second user & admin user
    const bobSignup = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { name: 'Bob', email: 'bob@example.com', password: 'password123' },
    });
    assert.equal(bobSignup.status, 201);
    const bobToken = bobSignup.data.data.token;

    const adminSignup = await request(baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { name: 'Admin', email: 'admin@example.com', password: 'password123', role: 'admin' },
    });
    assert.equal(adminSignup.status, 201);
    const adminToken = adminSignup.data.data.token;
    passed += 1;

    // 6. Notes CRUD + Ownership checks
    const createNote = await request(baseUrl, '/api/notes', {
      method: 'POST',
      token: aliceToken,
      body: { title: 'Lab 4 Notes', content: 'JWT + Bcrypt + Socket.IO', isPinned: true },
    });
    assert.equal(createNote.status, 201);
    const noteId = createNote.data.data.note.id;
    assert.equal(createNote.data.data.note.isPinned, true);

    const listNotes = await request(baseUrl, '/api/notes?search=JWT', { token: aliceToken });
    assert.equal(listNotes.status, 200);
    assert.equal(listNotes.data.count, 1);

    const bobReadAliceNote = await request(baseUrl, `/api/notes/${noteId}`, { token: bobToken });
    assert.equal(bobReadAliceNote.status, 403);

    const bobUpdateAliceNote = await request(baseUrl, `/api/notes/${noteId}`, {
      method: 'PUT',
      token: bobToken,
      body: { title: 'Hacked' },
    });
    assert.equal(bobUpdateAliceNote.status, 403);

    const updateNote = await request(baseUrl, `/api/notes/${noteId}`, {
      method: 'PUT',
      token: aliceToken,
      body: { content: 'Updated JWT + Socket.IO notes' },
    });
    assert.equal(updateNote.status, 200);
    assert.equal(updateNote.data.data.note.content, 'Updated JWT + Socket.IO notes');

    const deleteNote = await request(baseUrl, `/api/notes/${noteId}`, {
      method: 'DELETE',
      token: aliceToken,
    });
    assert.equal(deleteNote.status, 200);

    const getDeleted = await request(baseUrl, `/api/notes/${noteId}`, { token: aliceToken });
    assert.equal(getDeleted.status, 404);
    passed += 1;

    // 7. RBAC checks
    const userAdminBlocked = await request(baseUrl, '/api/admin/users', { token: aliceToken });
    assert.equal(userAdminBlocked.status, 403);

    const adminUsers = await request(baseUrl, '/api/admin/users', { token: adminToken });
    assert.equal(adminUsers.status, 200);
    assert.equal(adminUsers.data.count, 3);

    const auditLogs = await request(baseUrl, '/api/admin/audit-logs?limit=50', { token: adminToken });
    assert.equal(auditLogs.status, 200);
    const loggedEvents = new Set(auditLogs.data.data.logs.map((l) => l.eventName));
    for (const expected of [
      'user:registered',
      'user:loggedIn',
      'auth:failed',
      'auth:unauthorized',
      'auth:forbidden',
      'note:created',
      'note:updated',
      'note:deleted',
    ]) {
      assert.ok(loggedEvents.has(expected), `Missing audit log for ${expected}`);
    }
    passed += 1;

    // 8. Socket.IO JWT Auth & Real-Time Chat
    const rejectedSocket = await connectSocketIO(port, null, { expectReject: true });
    assert.equal(rejectedSocket.rejected, true);

    const aliceSocket = await connectSocketIO(port, aliceToken);
    const bobSocket = await connectSocketIO(port, bobToken);

    await waitForSocketEvent(aliceSocket, 'room_history');
    await waitForSocketEvent(bobSocket, 'room_history');

    aliceSocket.ws.send(
      `42${JSON.stringify(['send_message', { room: 'general', content: 'Hello from real-time Socket.IO!' }])}`
    );

    const received = await waitForSocketEvent(bobSocket, 'receive_message');
    assert.equal(received.senderName, 'Alice');
    assert.equal(received.content, 'Hello from real-time Socket.IO!');

    const historyRes = await request(baseUrl, '/api/chat/messages?room=general', { token: bobToken });
    assert.equal(historyRes.status, 200);
    assert.equal(historyRes.data.count, 1);
    assert.equal(historyRes.data.data.messages[0].content, 'Hello from real-time Socket.IO!');

    aliceSocket.ws.close();
    bobSocket.ws.close();
    passed += 1;

    console.log(`\n[TEST] ALL ${passed} VERIFICATION SUITES PASSED!`);
  } finally {
    await new Promise((resolve) => io.close(() => server.close(resolve)));
    closeDatabase();
  }
}

runTests().catch((err) => {
  console.error('[TEST] FAILED:', err);
  process.exit(1);
});
