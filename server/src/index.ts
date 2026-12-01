import { createApp } from "./app";
import { getConfig } from "./config";
import { getPool } from "./db";
import { migrate } from "./migrate";
import { seedIfEmpty } from "./seed";

async function main(): Promise<void> {
  await migrate();
  if (getConfig().seedDemo) await seedIfEmpty();
  const app = createApp();
  const port = getConfig().port;
  app.listen(port, () => {
    console.log(`STI Time Off API listening on ${port}`);
  });
}

main().catch(async (error) => {
  console.error(error);
  await getPool().end().catch(() => undefined);
  process.exit(1);
});
