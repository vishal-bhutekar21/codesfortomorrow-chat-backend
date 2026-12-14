# Chat Backend (Node.js + TypeScript + PostgreSQL + Firebase Firestore)

A clean, production-style chat backend built with **Node.js**, **TypeScript (strict mode)**, **PostgreSQL**, and **Firebase Firestore**.

## How It Works (Simple Overview)

- **PostgreSQL** stores **users** and **chat rooms** (who is talking to whom). It also prevents duplicate 1:1 chats between the same two people.
- **Firebase Firestore** stores **messages**, **read receipts** (who read which message and when), and **last seen** pointers (the last message each user saw in a chat).

---

## Quick Start (4 Easy Steps)

1. **Install packages:**
   ```bash
   npm install
   ```

2. **Set up PostgreSQL tables:**
   ```bash
   psql "$DATABASE_URL" -f schema.sql
   ```

3. **Add your environment variables:**
   ```bash
   cp .env.example .env
   ```
   Open `.env` and add your PostgreSQL `DATABASE_URL` and Firebase service account path (`GOOGLE_APPLICATION_CREDENTIALS`).

4. **Start the server:**
   ```bash
   npm run dev
   ```
   The server runs at `http://localhost:3000`.

---

## Run Checks & Tests

```bash
npm run typecheck   # Verifies strict TypeScript types
npm test            # Runs all automated API tests
```

---

## APIs Implemented

### 1. Create or Get a 1:1 Chat
`POST /chat/create`
- **Body:** `{ "userAId": "uuid-1", "userBId": "uuid-2" }`
- **Response:** `{ "chatId": "..." }`
- Calling this again with the same two users returns the **same** `chatId` (no duplicates).

### 2. Send a Message
`POST /chat/:chatId/message/send`
- **Body:** `{ "senderId": "uuid-1", "text": "Hello!" }`
- **Response:** `{ "message": { "id": "...", "text": "Hello!", "timestamp": "..." } }`
- Checks that `senderId` is a member of the chat before saving to Firestore.

### 3. Get Messages (Ordered by Time)
`GET /chat/:chatId/messages?limit=50`
- **Response:** `{ "messages": [ ... ] }`
- Returns messages ordered by `timestamp`.

### 4. Mark a Message as Read
`POST /chat/:chatId/message/:messageId/read`
- **Body:** `{ "userId": "uuid-2" }`
- **Response:** `{ "ok": true }`
- Updates the `readBy` receipt for that user in Firestore.

### 5. Update Last Seen Message
`POST /chat/:chatId/lastseen`
- **Body:** `{ "userId": "uuid-2", "messageId": "msg-id" }`
- **Response:** `{ "lastSeen": { "userId": "uuid-2", "messageId": "msg-id", "updatedAt": "..." } }`

### 6. List a User's Chats
`GET /user/:userId/chats`
- **Response:** `{ "chats": [ { "id": "...", "type": "direct", "memberIds": ["uuid-1", "uuid-2"] } ] }`

---

## Bonus Features Included

- **Group Chats:**
  - `POST /chat/group` — Create a group chat (`{ "name": "Team", "creatorId": "...", "memberIds": ["..."] }`)
  - `POST /chat/:chatId/members` — Add a member (`{ "userId": "..." }`)
  - `DELETE /chat/:chatId/members/:userId` — Remove a member
- **Edit & Delete Messages:**
  - `PATCH /chat/:chatId/message/:messageId` — Edit a message (`{ "senderId": "...", "text": "Updated" }`)
  - `DELETE /chat/:chatId/message/:messageId` — Soft-delete a message (`{ "senderId": "..." }`)
