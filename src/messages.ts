export interface Message {
  id: number;
  channel_id: number;
  type: 'text' | 'image';
  content: string;
  created_at: string;
  expires_at: string;
}

export interface Channel {
  id: number;
  name: string;
  latest: Message | null;
  unread_count: number;
  next_unread_expiry: string | null;
}

export function isActive(message: Pick<Message, 'expires_at'>, now: number): boolean {
  return Date.parse(message.expires_at) > now;
}

export function imageSource(content: string): string | null {
  return /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(content)
    ? content : null;
}

export function remainingTime(ms: number): string {
  if (ms <= 60000) return `${Math.ceil(ms / 1000)}s left`;
  if (ms <= 3600000) return `${Math.ceil(ms / 60000)}m left`;
  if (ms <= 86400000) return `${Math.ceil(ms / 3600000)}h left`;
  return `${Math.ceil(ms / 86400000)}d left`;
}
