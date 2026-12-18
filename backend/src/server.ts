import { createApp } from './app.js';
import { loadEnv } from './config/env.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const shouldSeed = env.NODE_ENV !== 'production' && env.ENABLE_DEV_SIMULATOR;
  const ctx = await createApp({ env, seed: shouldSeed });

  await ctx.app.listen({ port: env.PORT, host: env.HOST });
  ctx.app.log.info(
    { port: env.PORT, host: env.HOST, dbDriver: env.DB_DRIVER },
    'KitchenRoof API & Real-Time Hub listening',
  );

  const shutdown = async (signal: string) => {
    ctx.app.log.info({ signal }, 'Shutting down gracefully');
    await ctx.close();
    process.exit(0);
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
