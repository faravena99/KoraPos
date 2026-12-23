export interface UserAuthRecord {
  id: string;
  tenant_id?: string;
  email: string;
  username: string;
  full_name: string;
  password_hash: string;
  supervisor_pin_hash: string | null;
  is_active: boolean;
  failed_login_count: number;
  locked_until: Date | null;
  token_version: number;
  pin_failed_count?: number;
  pin_locked_until?: Date | null;
}

export interface UserRbacContext {
  roles: string[];
  permissions: string[];
  branchIds: string[];
}

export interface RefreshTokenRecord {
  id: string;
  user_id: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
}

export interface SupervisorPinRecord {
  id: string;
  username: string;
  full_name: string;
  supervisor_pin_hash: string;
  pin_failed_count: number;
  pin_locked_until: Date | null;
}

export const AUTH_REPOSITORY_PORT = Symbol('AUTH_REPOSITORY_PORT');

export interface AuthRepositoryPort {
  findUserByIdentifier(identifier: string): Promise<UserAuthRecord | null>;
  findUserById(userId: string): Promise<UserAuthRecord | null>;
  getUserRbacContext(userId: string): Promise<UserRbacContext>;
  getUserPreferences(userId: string): Promise<Record<string, unknown>>;
  recordFailedLogin(userId: string, lockMinutes: number, maxAttempts: number): Promise<void>;
  resetFailedLogin(userId: string): Promise<void>;
  storeRefreshToken(params: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
    userAgent?: string;
    ipAddress?: string;
  }): Promise<void>;
  findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  revokeRefreshToken(id: string): Promise<void>;
  revokeTokenFamily(familyId: string): Promise<void>;
  revokeAllUserTokens(userId: string): Promise<void>;
  findSupervisorsWithPin(options?: {
    supervisorUsername?: string;
    branchIds?: string[];
  }): Promise<SupervisorPinRecord[]>;
  recordFailedSupervisorPin(userId: string, lockMinutes: number, maxAttempts: number): Promise<void>;
  resetSupervisorPinFailures(userId: string): Promise<void>;
}
