export type Message = {
  id: number;
  channel_id: number;
  created_at: string;
  expires_at: string;
} & (
  | { type: 'text'; content: string }
  | { type: 'image'; content: null }
);

export interface Channel {
  id: number;
  name: string;
  latest: Message | null;
  unread_count: number;
  next_unread_expiry: string | null;
}

export function timedMessage(message: Message) {
  const end = Date.parse(message.expires_at);
  return { ...message, end, duration: end - Date.parse(message.created_at) };
}

export function activeMessages(messages: ReturnType<typeof timedMessage>[], now: number) {
  return messages.filter(message => message.end > now);
}

export function remainingTime(ms: number): string {
  if (ms <= 60000) return `${Math.ceil(ms / 1000)}s left`;
  if (ms <= 3600000) return `${Math.ceil(ms / 60000)}m left`;
  if (ms <= 86400000) return `${Math.ceil(ms / 3600000)}h left`;
  return `${Math.ceil(ms / 86400000)}d left`;
}
