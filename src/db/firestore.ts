import { initializeApp, getApps, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore, type Firestore, type QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { env } from '../config/env.js';
import type { LastSeenRecord, MessageRecord } from '../types/chat.js';

export interface MessageStore {
  sendMessage(chatId: string, senderId: string, text: string): Promise<MessageRecord>;
  getMessages(chatId: string, limit: number): Promise<MessageRecord[]>;
  markMessageRead(chatId: string, messageId: string, userId: string): Promise<void>;
  updateLastSeen(chatId: string, userId: string, messageId: string): Promise<LastSeenRecord>;
  editMessage(chatId: string, messageId: string, senderId: string, text: string): Promise<MessageRecord | null>;
  deleteMessage(chatId: string, messageId: string, senderId: string): Promise<boolean>;
}

function getFirestoreDb(): Firestore {
  if (!getApps().length) {
    if (env.firebaseProjectId && env.firebaseClientEmail && env.firebasePrivateKey) {
      initializeApp({
        credential: cert({
          projectId: env.firebaseProjectId,
          clientEmail: env.firebaseClientEmail,
          privateKey: env.firebasePrivateKey,
        }),
      });
    } else {
      initializeApp({
        credential: applicationDefault(),
      });
    }
  }
  return getFirestore();
}

export class FirestoreMessageStore implements MessageStore {
  private get db() {
    return getFirestoreDb();
  }

  async sendMessage(chatId: string, senderId: string, text: string): Promise<MessageRecord> {
    const now = new Date().toISOString();
    const docRef = this.db.collection('chats').doc(chatId).collection('messages').doc();
    const payload = {
      chatId,
      senderId,
      text,
      timestamp: now,
      editedAt: null,
      deleted: false,
      readBy: {
        [senderId]: { readAt: now },
      },
    };
    await docRef.set(payload);
    return { id: docRef.id, ...payload };
  }

  async getMessages(chatId: string, limit: number): Promise<MessageRecord[]> {
    const snap = await this.db
      .collection('chats')
      .doc(chatId)
      .collection('messages')
      .orderBy('timestamp', 'asc')
      .limit(limit)
      .get();

    return snap.docs.map((doc: QueryDocumentSnapshot) => ({
      id: doc.id,
      ...(doc.data() as Omit<MessageRecord, 'id'>),
    }));
  }

  async markMessageRead(chatId: string, messageId: string, userId: string): Promise<void> {
    const docRef = this.db.collection('chats').doc(chatId).collection('messages').doc(messageId);
    await docRef.update({
      [`readBy.${userId}`]: { readAt: new Date().toISOString() },
    });
  }

  async updateLastSeen(chatId: string, userId: string, messageId: string): Promise<LastSeenRecord> {
    const record: LastSeenRecord = {
      userId,
      messageId,
      updatedAt: new Date().toISOString(),
    };
    await this.db
      .collection('chats')
      .doc(chatId)
      .collection('lastSeen')
      .doc(userId)
      .set(record, { merge: true });
    return record;
  }

  async editMessage(
    chatId: string,
    messageId: string,
    senderId: string,
    text: string,
  ): Promise<MessageRecord | null> {
    const docRef = this.db.collection('chats').doc(chatId).collection('messages').doc(messageId);
    const snap = await docRef.get();
    if (!snap.exists) return null;
    const data = snap.data() as Omit<MessageRecord, 'id'>;
    if (data.senderId !== senderId || data.deleted) return null;

    const editedAt = new Date().toISOString();
    await docRef.update({ text, editedAt });
    return { id: snap.id, ...data, text, editedAt };
  }

  async deleteMessage(chatId: string, messageId: string, senderId: string): Promise<boolean> {
    const docRef = this.db.collection('chats').doc(chatId).collection('messages').doc(messageId);
    const snap = await docRef.get();
    if (!snap.exists) return false;
    const data = snap.data() as Omit<MessageRecord, 'id'>;
    if (data.senderId !== senderId) return false;

    await docRef.update({ deleted: true, text: '[deleted]' });
    return true;
  }
}
