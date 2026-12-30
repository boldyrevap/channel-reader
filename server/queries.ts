export const messagesSql = `
  SELECT id, channel_id, type, content, created_at, expires_at
  FROM messages
  WHERE channel_id = $1 AND expires_at > now()
  ORDER BY created_at, id
`;

export const channelsSql = `
  WITH active AS (
    SELECT DISTINCT ON (m.channel_id)
      m.channel_id,
      m AS latest,
      (count(*) FILTER (WHERE r.message_id IS NULL) OVER channel)::int AS unread_count,
      min(m.expires_at) FILTER (WHERE r.message_id IS NULL) OVER channel AS next_unread_expiry
    FROM messages m
    LEFT JOIN message_reads r ON r.message_id = m.id AND r.user_id = $1
    WHERE m.expires_at > now()
    WINDOW channel AS (PARTITION BY m.channel_id)
    ORDER BY m.channel_id, m.created_at DESC, m.id DESC
  )
  SELECT c.id, c.name, row_to_json(a.latest) AS latest, coalesce(a.unread_count, 0) AS unread_count,
         a.next_unread_expiry
  FROM channels c
  LEFT JOIN active a ON a.channel_id = c.id
  ORDER BY c.id
`;
