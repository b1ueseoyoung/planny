// 액세스·리프레시 토큰 전용 보안 저장소 추상화.
// 실제 앱에서는 expo-secure-store(iOS Keychain / Android Keystore)에 저장하고,
// SQLite나 로그에는 토큰 원문을 남기지 않는다.

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface SecureStoreBackend {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface SecureTokenStore {
  read(): Promise<AuthTokens | null>;
  save(tokens: AuthTokens): Promise<void>;
  clear(): Promise<void>;
}

// expo-secure-store 키는 영숫자, '.', '-', '_'만 허용한다.
export const ACCESS_TOKEN_KEY = "planny_access_token";
export const REFRESH_TOKEN_KEY = "planny_refresh_token";

export function createSecureTokenStore(backend: SecureStoreBackend): SecureTokenStore {
  return {
    async read(): Promise<AuthTokens | null> {
      const [accessToken, refreshToken] = await Promise.all([
        backend.getItemAsync(ACCESS_TOKEN_KEY),
        backend.getItemAsync(REFRESH_TOKEN_KEY),
      ]);
      if (!refreshToken) {
        return null;
      }
      return {
        accessToken: accessToken ?? "",
        refreshToken,
      };
    },
    async save(tokens: AuthTokens): Promise<void> {
      await Promise.all([
        backend.setItemAsync(ACCESS_TOKEN_KEY, tokens.accessToken),
        backend.setItemAsync(REFRESH_TOKEN_KEY, tokens.refreshToken),
      ]);
    },
    async clear(): Promise<void> {
      await Promise.all([
        backend.deleteItemAsync(ACCESS_TOKEN_KEY),
        backend.deleteItemAsync(REFRESH_TOKEN_KEY),
      ]);
    },
  };
}
