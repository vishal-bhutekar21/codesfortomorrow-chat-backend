import { Router } from 'express';
import { z } from 'zod';
import type { RelationalStore } from '../db/postgres.js';
import type { MessageStore } from '../db/firestore.js';

const createChatSchema = z.object({
  userAId: z.string().min(1),
  userBId: z.string().min(1),
});

const sendMessageSchema = z.object({
  senderId: z.string().min(1),
  text: z.string().min(1).max(4000),
});

const readReceiptSchema = z.object({
  userId: z.string().min(1),
});

const lastSeenSchema = z.object({
  userId: z.string().min(1),
  messageId: z.string().min(1),
});

const createGroupSchema = z.object({
  name: z.string().min(1).max(120),
  creatorId: z.string().min(1),
  memberIds: z.array(z.string().min(1)).min(1),
});

const editMessageSchema = z.object({
  senderId: z.string().min(1),
  text: z.string().min(1).max(4000),
});

export function createChatRouter(relational: RelationalStore, messages: MessageStore): Router {
  const router = Router();

  // 1. Create or Get 1:1 Chat
  router.post('/chat/create', async (req, res, next) => {
    try {
      const parsed = createChatSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
        return;
      }
      const { userAId, userBId } = parsed.data;
      if (userAId === userBId) {
        res.status(400).json({ error: 'userAId and userBId must be different' });
        return;
      }
      const chatId = await relational.createOrGetDirectChat(userAId, userBId);
      res.status(200).json({ chatId });
    } catch (err) {
      next(err);
    }
  });

  // 2. Send Message
  router.post('/chat/:chatId/message/send', async (req, res, next) => {
    try {
      const { chatId } = req.params;
      const parsed = sendMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
        return;
      }
      const isMember = await relational.isChatMember(chatId, parsed.data.senderId);
      if (!isMember) {
        res.status(403).json({ error: 'Sender is not a member of this chat' });
        return;
      }
      const message = await messages.sendMessage(chatId, parsed.data.senderId, parsed.data.text);
      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  });

  // 3. Get Messages ordered by timestamp
  router.get('/chat/:chatId/messages', async (req, res, next) => {
    try {
      const { chatId } = req.params;
      const rawLimit = Number(req.query.limit ?? 50);
      const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, rawLimit), 100) : 50;

      const exists = await relational.chatExists(chatId);
      if (!exists) {
        res.status(404).json({ error: 'Chat not found' });
        return;
      }

      const items = await messages.getMessages(chatId, limit);
      res.status(200).json({ messages: items });
    } catch (err) {
      next(err);
    }
  });

  // 4. Mark Message Read
  router.post('/chat/:chatId/message/:messageId/read', async (req, res, next) => {
    try {
      const { chatId, messageId } = req.params;
      const parsed = readReceiptSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
        return;
      }
      const isMember = await relational.isChatMember(chatId, parsed.data.userId);
      if (!isMember) {
        res.status(403).json({ error: 'User is not a member of this chat' });
        return;
      }
      await messages.markMessageRead(chatId, messageId, parsed.data.userId);
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // 5. Update Last Seen Message
  router.post('/chat/:chatId/lastseen', async (req, res, next) => {
    try {
      const { chatId } = req.params;
      const parsed = lastSeenSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
        return;
      }
      const isMember = await relational.isChatMember(chatId, parsed.data.userId);
      if (!isMember) {
        res.status(403).json({ error: 'User is not a member of this chat' });
        return;
      }
      const lastSeen = await messages.updateLastSeen(chatId, parsed.data.userId, parsed.data.messageId);
      res.status(200).json({ lastSeen });
    } catch (err) {
      next(err);
    }
  });

  // 6. List User Chats
  router.get('/user/:userId/chats', async (req, res, next) => {
    try {
      const { userId } = req.params;
      const chats = await relational.getUserChats(userId);
      res.status(200).json({ chats });
    } catch (err) {
      next(err);
    }
  });

  // Bonus: Group Chat Creation & Member Management
  router.post('/chat/group', async (req, res, next) => {
    try {
      const parsed = createGroupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
        return;
      }
      const chatId = await relational.createGroupChat(
        parsed.data.name,
        parsed.data.creatorId,
        parsed.data.memberIds,
      );
      res.status(201).json({ chatId });
    } catch (err) {
      next(err);
    }
  });

  router.post('/chat/:chatId/members', async (req, res, next) => {
    try {
      const { chatId } = req.params;
      const parsed = readReceiptSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
        return;
      }
      await relational.addGroupMember(chatId, parsed.data.userId);
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/chat/:chatId/members/:userId', async (req, res, next) => {
    try {
      await relational.removeGroupMember(req.params.chatId, req.params.userId);
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Bonus: Edit & Delete Message
  router.patch('/chat/:chatId/message/:messageId', async (req, res, next) => {
    try {
      const { chatId, messageId } = req.params;
      const parsed = editMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid input', details: parsed.error.flatten() });
        return;
      }
      const updated = await messages.editMessage(chatId, messageId, parsed.data.senderId, parsed.data.text);
      if (!updated) {
        res.status(404).json({ error: 'Message not found or not editable by sender' });
        return;
      }
      res.status(200).json({ message: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/chat/:chatId/message/:messageId', async (req, res, next) => {
    try {
      const { chatId, messageId } = req.params;
      const senderId = String(req.body?.senderId ?? req.query.senderId ?? '');
      if (!senderId) {
        res.status(400).json({ error: 'senderId is required' });
        return;
      }
      const deleted = await messages.deleteMessage(chatId, messageId, senderId);
      if (!deleted) {
        res.status(404).json({ error: 'Message not found or not owned by sender' });
        return;
      }
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
