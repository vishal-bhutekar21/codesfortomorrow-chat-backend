# Chat Backend (Node.js + TypeScript + PostgreSQL + Firebase Firestore)

Backend service for 1:1 and group chats:
- **PostgreSQL:** Stores `users`, `chats`, and `chat_members` with idempotent 1:1 chat creation (`direct_pair_key`).
- **Firebase Firestore:** Stores `messages`, `readBy` read receipts, and per-user `lastSeen` pointers.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create PostgreSQL database and apply schema:
   ```bash
   psql "$DATABASE_URL" -f schema.sql
   ```
3. Configure environment variables:
   ```bash
   cp .env.example .env
   # Set DATABASE_URL and GOOGLE_APPLICATION_CREDENTIALS (or inline FIREBASE_* vars)
   ```
4. Run:
   ```bash
   npm run dev
   ```
5. Typecheck & Test:
   ```bash
   npm run typecheck
   npm test
   ```

## APIs Implemented

1. `POST /chat/create` — Body: `{ userAId, userBId }` → `{ chatId }`
2. `POST /chat/:chatId/message/send` — Body: `{ senderId, text }` → `{ message }`
3. `GET /chat/:chatId/messages?limit=50` → `{ messages }` (ordered by timestamp)
4. `POST /chat/:chatId/message/:messageId/read` — Body: `{ userId }` → `{ ok: true }`
5. `POST /chat/:chatId/lastseen` — Body: `{ userId, messageId }` → `{ lastSeen }`
6. `GET /user/:userId/chats` → `{ chats }` (with `memberIds` from PostgreSQL)

### Bonus Endpoints
- `POST /chat/group` — Create group chat (`{ name, creatorId, memberIds }`)
- `POST /chat/:chatId/members` / `DELETE /chat/:chatId/members/:userId` — Manage group members
- `PATCH /chat/:chatId/message/:messageId` — Edit message
- `DELETE /chat/:chatId/message/:messageId` — Soft-delete message
