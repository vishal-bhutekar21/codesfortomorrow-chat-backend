import express, { type NextFunction, type Request, type Response } from 'express';
import type { RelationalStore } from './db/postgres.js';
import type { MessageStore } from './db/firestore.js';
import { createChatRouter } from './routes/chat.routes.js';

export function createApp(relational: RelationalStore, messages: MessageStore) {
  const app = express();
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  app.use(createChatRouter(relational, messages));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
