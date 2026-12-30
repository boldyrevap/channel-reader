const activeMessages = `
  SELECT id, channel_id, type, CASE WHEN type = 'text' THEN content END AS content,
         created_at, expires_at
  FROM messages
  WHERE expires_at > now()
`;

export const messagesSql = `
  ${activeMessages}
    AND channel_id = $1
  ORDER BY created_at, id
`;

export const imageSql = `
  SELECT content
  FROM messages
  WHERE id = $1 AND type = 'image' AND expires_at > now()
`;

export const channelsSql = `
  WITH active AS (${activeMessages}),
  summaries AS (
    SELECT DISTINCT ON (m.channel_id)
      m.channel_id,
      m AS latest,
      (count(*) FILTER (WHERE r.message_id IS NULL) OVER channel)::int AS unread_count,
      min(m.expires_at) FILTER (WHERE r.message_id IS NULL) OVER channel AS next_unread_expiry
    FROM active m
    LEFT JOIN message_reads r ON r.message_id = m.id AND r.user_id = $1
    WINDOW channel AS (PARTITION BY m.channel_id)
    ORDER BY m.channel_id, m.created_at DESC, m.id DESC
  )
  SELECT c.id, c.name, row_to_json(s.latest) AS latest, coalesce(s.unread_count, 0) AS unread_count,
         s.next_unread_expiry
  FROM channels c
  LEFT JOIN summaries s ON s.channel_id = c.id
  ORDER BY c.id
`;
