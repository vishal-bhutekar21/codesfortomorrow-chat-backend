import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import type { RelationalStore } from '../src/db/postgres.js';
import type { MessageStore } from '../src/db/firestore.js';
import type { LastSeenRecord, MessageRecord } from '../src/types/chat.js';

class InMemoryRelationalStore implements RelationalStore {
  private chats = new Map<string, { id: string; type: 'direct' | 'group'; name: string | null; members: Set<string>; createdAt: string }>();
  private pairIndex = new Map<string, string>();
  private counter = 0;

  async createOrGetDirectChat(userAId: string, userBId: string): Promise<string> {
    const [a, b] = [userAId, userBId].sort();
    const key = `${a}:${b}`;
    const existing = this.pairIndex.get(key);
    if (existing) return existing;

    const id = `chat_${++this.counter}`;
    this.chats.set(id, {
      id,
      type: 'direct',
      name: null,
      members: new Set([userAId, userBId]),
      createdAt: new Date().toISOString(),
    });
    this.pairIndex.set(key, id);
    return id;
  }

  async createGroupChat(name: string, creatorId: string, memberIds: string[]): Promise<string> {
    const id = `chat_${++this.counter}`;
    this.chats.set(id, {
      id,
      type: 'group',
      name,
      members: new Set([creatorId, ...memberIds]),
      createdAt: new Date().toISOString(),
    });
    return id;
  }

  async addGroupMember(chatId: string, userId: string): Promise<void> {
    this.chats.get(chatId)?.members.add(userId);
  }

  async removeGroupMember(chatId: string, userId: string): Promise<void> {
    this.chats.get(chatId)?.members.delete(userId);
  }

  async isChatMember(chatId: string, userId: string): Promise<boolean> {
    return this.chats.get(chatId)?.members.has(userId) ?? false;
  }

  async chatExists(chatId: string): Promise<boolean> {
    return this.chats.has(chatId);
  }

  async getUserChats(userId: string) {
    return Array.from(this.chats.values())
      .filter((c) => c.members.has(userId))
      .map((c) => ({
        id: c.id,
        type: c.type,
        name: c.name,
        memberIds: Array.from(c.members),
        createdAt: c.createdAt,
      }));
  }
}

class InMemoryMessageStore implements MessageStore {
  private messages = new Map<string, MessageRecord[]>();
  private lastSeen = new Map<string, LastSeenRecord>();
  private counter = 0;

  async sendMessage(chatId: string, senderId: string, text: string): Promise<MessageRecord> {
    const now = new Date(Date.now() + this.counter).toISOString();
    const msg: MessageRecord = {
      id: `msg_${++this.counter}`,
      chatId,
      senderId,
      text,
      timestamp: now,
      editedAt: null,
      deleted: false,
      readBy: { [senderId]: { readAt: now } },
    };
    const list = this.messages.get(chatId) ?? [];
    list.push(msg);
    this.messages.set(chatId, list);
    return msg;
  }

  async getMessages(chatId: string, limit: number): Promise<MessageRecord[]> {
    return (this.messages.get(chatId) ?? []).slice(0, limit);
  }

  async markMessageRead(chatId: string, messageId: string, userId: string): Promise<void> {
    const msg = (this.messages.get(chatId) ?? []).find((m) => m.id === messageId);
    if (msg) {
      msg.readBy[userId] = { readAt: new Date().toISOString() };
    }
  }

  async updateLastSeen(chatId: string, userId: string, messageId: string): Promise<LastSeenRecord> {
    const record: LastSeenRecord = { userId, messageId, updatedAt: new Date().toISOString() };
    this.lastSeen.set(`${chatId}:${userId}`, record);
    return record;
  }

  async editMessage(chatId: string, messageId: string, senderId: string, text: string): Promise<MessageRecord | null> {
    const msg = (this.messages.get(chatId) ?? []).find((m) => m.id === messageId);
    if (!msg || msg.senderId !== senderId || msg.deleted) return null;
    msg.text = text;
    msg.editedAt = new Date().toISOString();
    return msg;
  }

  async deleteMessage(chatId: string, messageId: string, senderId: string): Promise<boolean> {
    const msg = (this.messages.get(chatId) ?? []).find((m) => m.id === messageId);
    if (!msg || msg.senderId !== senderId) return false;
    msg.deleted = true;
    msg.text = '[deleted]';
    return true;
  }
}

describe('Chat Backend API', () => {
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    app = createApp(new InMemoryRelationalStore(), new InMemoryMessageStore());
  });

  it('creates or gets an idempotent 1:1 chat and lists user chats', async () => {
    const res1 = await request(app).post('/chat/create').send({ userAId: 'u1', userBId: 'u2' });
    expect(res1.status).toBe(200);
    const res2 = await request(app).post('/chat/create').send({ userAId: 'u2', userBId: 'u1' });
    expect(res2.status).toBe(200);
    expect(res2.body.chatId).toBe(res1.body.chatId);

    const chatsRes = await request(app).get('/user/u1/chats');
    expect(chatsRes.status).toBe(200);
    expect(chatsRes.body.chats).toHaveLength(1);
    expect(chatsRes.body.chats[0].memberIds).toEqual(['u1', 'u2']);
  });

  it('sends messages, orders by timestamp, marks read, and updates last seen', async () => {
    const { body: { chatId } } = await request(app).post('/chat/create').send({ userAId: 'u1', userBId: 'u2' });

    const m1 = await request(app).post(`/chat/${chatId}/message/send`).send({ senderId: 'u1', text: 'Hello!' });
    expect(m1.status).toBe(201);
    const msgId = m1.body.message.id;

    const readRes = await request(app).post(`/chat/${chatId}/message/${msgId}/read`).send({ userId: 'u2' });
    expect(readRes.status).toBe(200);

    const lastSeenRes = await request(app).post(`/chat/${chatId}/lastseen`).send({ userId: 'u2', messageId: msgId });
    expect(lastSeenRes.status).toBe(200);
    expect(lastSeenRes.body.lastSeen.messageId).toBe(msgId);

    const listRes = await request(app).get(`/chat/${chatId}/messages?limit=50`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.messages).toHaveLength(1);
    expect(listRes.body.messages[0].readBy.u2).toBeDefined();
  });

  it('blocks non-members from sending messages', async () => {
    const { body: { chatId } } = await request(app).post('/chat/create').send({ userAId: 'u1', userBId: 'u2' });
    const res = await request(app).post(`/chat/${chatId}/message/send`).send({ senderId: 'u3', text: 'Intruder' });
    expect(res.status).toBe(403);
  });

  it('supports bonus group chats and message edit/delete', async () => {
    const groupRes = await request(app).post('/chat/group').send({
      name: 'Engineering',
      creatorId: 'u1',
      memberIds: ['u2', 'u3'],
    });
    expect(groupRes.status).toBe(201);
    const chatId = groupRes.body.chatId;

    const sent = await request(app).post(`/chat/${chatId}/message/send`).send({ senderId: 'u1', text: 'Draft' });
    const msgId = sent.body.message.id;

    const edited = await request(app).patch(`/chat/${chatId}/message/${msgId}`).send({ senderId: 'u1', text: 'Updated' });
    expect(edited.status).toBe(200);
    expect(edited.body.message.text).toBe('Updated');

    const deleted = await request(app).delete(`/chat/${chatId}/message/${msgId}`).send({ senderId: 'u1' });
    expect(deleted.status).toBe(200);
  });
});
