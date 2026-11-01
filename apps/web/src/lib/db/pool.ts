import { Pool } from "pg";
import { databaseUrl } from "../env";

declare global {
  // eslint-disable-next-line no-var
  var __englishCloudPool: Pool | undefined;
}

export function getPool(): Pool {
  if (!global.__englishCloudPool) {
    global.__englishCloudPool = new Pool({ connectionString: databaseUrl() });
  }
  return global.__englishCloudPool;
}
