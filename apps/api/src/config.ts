const env = process.env;

export const config = {
  env: env.APP_ENV ?? 'dev',
  port: Number(env.API_PORT ?? 8787),
  databaseUrl: env.DATABASE_URL ?? 'postgres://lubriflow_app:lubriflow_app@127.0.0.1:54320/lubriflow',
  redisCacheUrl: env.REDIS_CACHE_URL ?? 'redis://127.0.0.1:63790',
  redisQueueUrl: env.REDIS_QUEUE_URL ?? 'redis://127.0.0.1:63791',
  cacheVersion: Number(env.CACHE_VERSION ?? 1),
  publicWebUrl: env.PUBLIC_WEB_URL ?? 'http://localhost:5173',
  powersyncUrl: env.POWERSYNC_URL ?? 'http://localhost:18090',
  cookieSecure: env.COOKIE_SECURE === 'true',
  outboxDispatcher: env.OUTBOX_DISPATCHER !== 'off',
  s3: {
    endpoint: env.S3_ENDPOINT ?? 'http://127.0.0.1:18333',
    bucket: env.S3_BUCKET ?? 'lubriflow',
    accessKey: env.S3_ACCESS_KEY ?? 'lubriflow',
    secretKey: env.S3_SECRET_KEY ?? 'lubriflow-secret',
    region: env.S3_REGION ?? 'us-east-1',
  },
  accessTtlSec: 15 * 60,
  refreshTtlDays: 30,
  powersyncTtlSec: 30 * 60,
  loginLimit: { max: 10, windowSec: 15 * 60 },
} as const;

export type Config = typeof config;
