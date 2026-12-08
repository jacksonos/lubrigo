process.env.APP_ENV = 'test';
process.env.DATABASE_URL ??= 'postgres://lubriflow_app:lubriflow_app@127.0.0.1:54320/lubriflow_test';
process.env.OUTBOX_DISPATCHER = 'off';
