export function createRateLimitRepository(database) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("A synchronous SQLite-compatible database is required.");
  }

  // One UPSERT makes window rollover and hit accounting a single atomic write.
  // This adapter remains synchronous internally until a native PostgreSQL adapter
  // is introduced; callers already await the async repository contract.
  return {
    async consume({ key, now, windowMs, maxHits }) {
      const row = database.prepare(`
        INSERT INTO rate_limits (bucket_key, hits, reset_at)
        VALUES (?, 1, ?)
        ON CONFLICT(bucket_key) DO UPDATE SET
          hits = CASE
            WHEN rate_limits.reset_at <= ? THEN 1
            WHEN rate_limits.hits <= ? THEN rate_limits.hits + 1
            ELSE rate_limits.hits
          END,
          reset_at = CASE
            WHEN rate_limits.reset_at <= ? THEN ?
            ELSE rate_limits.reset_at
          END
        RETURNING hits, reset_at AS resetAt
      `).get(key, now + windowMs, now, maxHits, now, now + windowMs);
      const hits = Number(row.hits);
      return { allowed: hits <= maxHits, hits: Math.min(hits, maxHits), resetAt: Number(row.resetAt) };
    },
  };
}

export function createPostgresRateLimitRepository(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A PostgreSQL pool with query() is required.");
  }

  return {
    async consume({ key, now, windowMs, maxHits }) {
      const result=await pool.query(`
        INSERT INTO rate_limits (bucket_key,hits,reset_at)
        VALUES ($1,1,$2)
        ON CONFLICT (bucket_key) DO UPDATE SET
          hits=CASE
            WHEN rate_limits.reset_at <= $3 THEN 1
            WHEN rate_limits.hits <= $4 THEN rate_limits.hits+1
            ELSE rate_limits.hits
          END,
          reset_at=CASE
            WHEN rate_limits.reset_at <= $3 THEN $2
            ELSE rate_limits.reset_at
          END
        RETURNING hits,reset_at AS "resetAt"
      `,[key,now+windowMs,now,maxHits]);
      const row=result.rows[0];
      const hits=Number(row.hits);
      return {allowed:hits<=maxHits,hits:Math.min(hits,maxHits),resetAt:Number(row.resetAt)};
    }
  };
}
