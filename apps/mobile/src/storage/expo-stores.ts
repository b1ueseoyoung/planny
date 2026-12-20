// Expo 네이티브 저장소 어댑터:
// - 앱 데이터(일정·지출·예산·오프라인 큐·테마): expo-sqlite (planny.db)
// - 액세스·리프레시 토큰: expo-secure-store (기기 전용 Keychain / Keystore)

import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import { createSecureTokenStore, type SecureTokenStore } from "../auth/token-store";
import { createSqliteKeyValueStorage, type MobileKeyValueStorage } from "./sqlite-kv";

const SECURE_OPTIONS: SecureStore.SecureStoreOptions = {
  // 백업으로 다른 기기에 복제되지 않도록 기기 전용으로 저장한다.
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

let cachedStorage: MobileKeyValueStorage | null = null;

/** 앱 전역에서 공유하는 SQLite 키-값 저장소 */
export function getMobileStorage(): MobileKeyValueStorage {
  if (!cachedStorage) {
    const db = SQLite.openDatabaseSync("planny.db");
    cachedStorage = createSqliteKeyValueStorage(db);
  }
  return cachedStorage;
}

/** expo-secure-store 기반 토큰 저장소 */
export const mobileTokenStore: SecureTokenStore = createSecureTokenStore({
  getItemAsync: (key) => SecureStore.getItemAsync(key, SECURE_OPTIONS),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, SECURE_OPTIONS),
  deleteItemAsync: (key) => SecureStore.deleteItemAsync(key, SECURE_OPTIONS),
});
