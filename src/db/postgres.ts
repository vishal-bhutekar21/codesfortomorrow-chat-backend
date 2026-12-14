import { Pool } from 'pg';
import { env } from '../config/env.js';

export const pool = new Pool({
  connectionString: env.databaseUrl,
});

export interface RelationalStore {
  createOrGetDirectChat(userAId: string, userBId: string): Promise<string>;
  createGroupChat(name: string, creatorId: string, memberIds: string[]): Promise<string>;
  addGroupMember(chatId: string, userId: string): Promise<void>;
  removeGroupMember(chatId: string, userId: string): Promise<void>;
  isChatMember(chatId: string, userId: string): Promise<boolean>;
  chatExists(chatId: string): Promise<boolean>;
  getUserChats(userId: string): Promise<Array<{ id: string; type: 'direct' | 'group'; name: string | null; memberIds: string[]; createdAt: string }>>;
}

export class PostgresStore implements RelationalStore {
  async createOrGetDirectChat(userAId: string, userBId: string): Promise<string> {
    const [first, second] = [userAId, userBId].sort();
    const pairKey = `${first}:${second}`;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existing = await client.query<{ id: string }>(
        'SELECT id FROM chats WHERE direct_pair_key = $1',
        [pairKey],
      );
      if (existing.rows[0]) {
        await client.query('COMMIT');
        return existing.rows[0].id;
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO chats (type, direct_pair_key) VALUES ('direct', $1)
         ON CONFLICT (direct_pair_key) DO UPDATE SET direct_pair_key = EXCLUDED.direct_pair_key
         RETURNING id`,
        [pairKey],
      );
      const chatId = inserted.rows[0]!.id;

      await client.query(
        `INSERT INTO chat_members (chat_id, user_id, role)
         VALUES ($1, $2, 'member'), ($1, $3, 'member')
         ON CONFLICT DO NOTHING`,
        [chatId, userAId, userBId],
      );

      await client.query('COMMIT');
      return chatId;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async createGroupChat(name: string, creatorId: string, memberIds: string[]): Promise<string> {
    const uniqueMembers = Array.from(new Set([creatorId, ...memberIds]));
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO chats (type, name) VALUES ('group', $1) RETURNING id`,
        [name],
      );
      const chatId = inserted.rows[0]!.id;

      for (const memberId of uniqueMembers) {
        const role = memberId === creatorId ? 'admin' : 'member';
        await client.query(
          `INSERT INTO chat_members (chat_id, user_id, role) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [chatId, memberId, role],
        );
      }

      await client.query('COMMIT');
      return chatId;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async addGroupMember(chatId: string, userId: string): Promise<void> {
    await pool.query(
      `INSERT INTO chat_members (chat_id, user_id, role) VALUES ($1, $2, 'member') ON CONFLICT DO NOTHING`,
      [chatId, userId],
    );
  }

  async removeGroupMember(chatId: string, userId: string): Promise<void> {
    await pool.query(`DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2`, [chatId, userId]);
  }

  async isChatMember(chatId: string, userId: string): Promise<boolean> {
    const res = await pool.query(
      `SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2`,
      [chatId, userId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async chatExists(chatId: string): Promise<boolean> {
    const res = await pool.query(`SELECT 1 FROM chats WHERE id = $1`, [chatId]);
    return (res.rowCount ?? 0) > 0;
  }

  async getUserChats(userId: string) {
    const res = await pool.query<{
      id: string;
      type: 'direct' | 'group';
      name: string | null;
      created_at: Date;
      member_ids: string[];
    }>(
      `SELECT c.id, c.type, c.name, c.created_at,
              ARRAY_AGG(cm2.user_id ORDER BY cm2.joined_at) AS member_ids
       FROM chats c
       INNER JOIN chat_members cm1 ON cm1.chat_id = c.id AND cm1.user_id = $1
       INNER JOIN chat_members cm2 ON cm2.chat_id = c.id
       GROUP BY c.id, c.type, c.name, c.created_at
       ORDER BY c.created_at DESC`,
      [userId],
    );

    return res.rows.map((r) => ({
      id: r.id,
      type: r.type,
      name: r.name,
      memberIds: r.member_ids,
      createdAt: r.created_at.toISOString(),
    }));
  }
}
