// expo-sqlite 동기 DB 위에 올리는 KeyValueStorage 구현.
// 인증 토큰은 절대로 여기 저장하지 않고 expo-secure-store(token-store.ts)에만 저장한다.

import type { KeyValueStorage } from "@planny/core/platform";

/** expo-sqlite의 SQLiteDatabase 중 우리가 쓰는 최소 동기 메서드 집합 (테스트에서 가볍게 대체 가능) */
export interface SqliteSyncDb {
  execSync(source: string): void;
  getFirstSync<T>(source: string, ...params: unknown[]): T | null;
  runSync(source: string, ...params: unknown[]): unknown;
}

export interface MobileKeyValueStorage extends KeyValueStorage {
  removeItem(key: string): void;
}

const INIT_SQL = `
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS kv_store (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
`;

export function createSqliteKeyValueStorage(db: SqliteSyncDb): MobileKeyValueStorage {
  db.execSync(INIT_SQL);

  return {
    getItem(key: string): string | null {
      const row = db.getFirstSync<{ value: string }>("SELECT value FROM kv_store WHERE key = ?", key);
      return row ? row.value : null;
    },
    setItem(key: string, value: string): void {
      db.runSync(
        "INSERT INTO kv_store (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        key,
        value,
      );
    },
    removeItem(key: string): void {
      db.runSync("DELETE FROM kv_store WHERE key = ?", key);
    },
  };
}
