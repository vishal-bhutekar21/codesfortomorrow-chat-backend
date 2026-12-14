import { env } from './config/env.js';
import { PostgresStore } from './db/postgres.js';
import { FirestoreMessageStore } from './db/firestore.js';
import { createApp } from './app.js';

const app = createApp(new PostgresStore(), new FirestoreMessageStore());

app.listen(env.port, () => {
  console.log(`Chat backend listening on http://localhost:${env.port}`);
});
