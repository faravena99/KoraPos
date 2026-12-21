export interface AuthenticatedUser {
  sub: string;
  email: string;
  username: string;
  fullName: string;
  roles: string[];
  permissions: string[];
  branchIds: string[];
  tokenVersion?: number;
}
