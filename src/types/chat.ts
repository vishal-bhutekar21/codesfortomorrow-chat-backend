export type ChatType = 'direct' | 'group';

export interface ChatRecord {
  id: string;
  type: ChatType;
  name: string | null;
  memberIds: string[];
  createdAt: string;
}

export interface ReadReceipt {
  readAt: string;
}

export interface MessageRecord {
  id: string;
  chatId: string;
  senderId: string;
  text: string;
  timestamp: string;
  editedAt?: string | null;
  deleted?: boolean;
  readBy: Record<string, ReadReceipt>;
}

export interface LastSeenRecord {
  userId: string;
  messageId: string;
  updatedAt: string;
}
