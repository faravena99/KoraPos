import { BadRequestException, ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { EventsController } from '../../../modules/events/infrastructure/events.controller';
import { InventoryService } from '../../../modules/inventory/inventory.service';
import { PosService } from '../../../modules/pos/pos.service';
import { RbacService } from '../../../modules/rbac/rbac.service';
import { AuthenticatedUser } from './auth-types';
import { assertBranchAccess } from './branch-access.util';
import { JwtAuthGuard } from './jwt.guard';
import { getJwtAccessSecret } from './jwt-secret.util';

const BRANCH_A = '11111111-1111-4111-8111-111111111101';
const BRANCH_B = '11111111-1111-4111-8111-111111111102';

function makeActor(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    sub: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    email: 'user@bazar.cl',
    username: 'user1',
    fullName: 'Usuario Test',
    roles: ['CASHIER'],
    permissions: ['pos:sale:read', 'pos:sale:create'],
    branchIds: [BRANCH_A],
    tokenVersion: 1,
    ...overrides,
  };
}

describe('Kora POS Security & Integrity Hardening', () => {
  describe('JWT Secret Fail-Fast (C-02)', () => {
    const origEnv = process.env;

    beforeEach(() => {
      process.env = { ...origEnv };
    });

    afterAll(() => {
      process.env = origEnv;
    });

    it('throws fatal error in production when JWT_ACCESS_SECRET is missing or short', () => {
      process.env.NODE_ENV = 'production';
      delete process.env.JWT_ACCESS_SECRET;
      expect(() => getJwtAccessSecret()).toThrow(/FATAL SECURITY ERROR/);

      process.env.JWT_ACCESS_SECRET = 'short-secret';
      expect(() => getJwtAccessSecret()).toThrow(/FATAL SECURITY ERROR/);
    });

    it('returns configured secret in production when >= 32 characters', () => {
      process.env.NODE_ENV = 'production';
      process.env.JWT_ACCESS_SECRET = 'super_secure_prod_secret_key_with_more_than_32_bytes_2026';
      expect(getJwtAccessSecret()).toBe(process.env.JWT_ACCESS_SECRET);
    });

    it('generates an ephemeral random secret in development without hardcoded literals', () => {
      process.env.NODE_ENV = 'test';
      delete process.env.JWT_ACCESS_SECRET;
      const first = getJwtAccessSecret();
      const second = getJwtAccessSecret();
      expect(first).toHaveLength(64);
      expect(first).toBe(second);
      expect(first).not.toContain('local_dev');
    });
  });

  describe('Branch Isolation (A-02)', () => {
    it('blocks non-SUPER_ADMIN from accessing another branch', () => {
      const cashierA = makeActor({ roles: ['CASHIER'], branchIds: [BRANCH_A] });
      expect(() => assertBranchAccess(cashierA, BRANCH_A)).not.toThrow();
      expect(() => assertBranchAccess(cashierA, BRANCH_B)).toThrow(ForbiddenException);
    });

    it('allows SUPER_ADMIN across all branches', () => {
      const admin = makeActor({ roles: ['SUPER_ADMIN'], branchIds: [BRANCH_A] });
      expect(() => assertBranchAccess(admin, BRANCH_B)).not.toThrow();
    });
  });

  describe('JwtAuthGuard CSRF & Live Token Revocation (A-04)', () => {
    const jwtService = new JwtService({ secret: getJwtAccessSecret() });

    const createContext = (req: Record<string, unknown>): ExecutionContext =>
      ({
        switchToHttp: () => ({ getRequest: () => req }),
      }) as unknown as ExecutionContext;

    it('rejects cookie-authenticated POST without anti-CSRF header', async () => {
      const actor = makeActor();
      const token = await jwtService.signAsync(actor, { secret: getJwtAccessSecret() });
      const guard = new JwtAuthGuard(jwtService);

      const ctx = createContext({
        method: 'POST',
        headers: {},
        cookies: { access_token: token },
      });

      await expect(guard.canActivate(ctx)).rejects.toThrow(ForbiddenException);
    });

    it('rejects valid JWT immediately when user token_version was incremented or deactivated', async () => {
      const actor = makeActor({ tokenVersion: 1 });
      const token = await jwtService.signAsync(actor, { secret: getJwtAccessSecret() });
      const fakeDb = {
        query: jest.fn().mockResolvedValue({ rows: [{ is_active: true, token_version: 2 }] }),
      };
      const guard = new JwtAuthGuard(jwtService, fakeDb as never);

      const ctx = createContext({
        method: 'GET',
        headers: { authorization: `Bearer ${token}` },
        cookies: {},
      });

      await expect(guard.canActivate(ctx)).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('RBAC Privilege Escalation Prevention (C-03)', () => {
    it('blocks BRANCH_MANAGER from creating a SUPER_ADMIN user', async () => {
      const fakeDb = {
        query: jest.fn().mockResolvedValue({
          rows: [{ id: 'role-super', code: 'SUPER_ADMIN', permissions: ['roles:manage', 'users:manage'] }],
        }),
      };
      const service = new RbacService(fakeDb as never, {} as never, { log: jest.fn() } as never);
      const branchManager = makeActor({
        roles: ['BRANCH_MANAGER'],
        permissions: ['users:read', 'users:manage'],
        branchIds: [BRANCH_A],
      });

      await expect(
        service.createUser(
          {
            email: 'evil@bazar.cl',
            username: 'evil',
            fullName: 'Escalation Test',
            password: 'Password1!',
            roleCode: 'SUPER_ADMIN',
            branchId: BRANCH_A,
          },
          branchManager,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks self-role modification in assignRole', async () => {
      const service = new RbacService({} as never, {} as never, { log: jest.fn() } as never);
      const manager = makeActor({ roles: ['BRANCH_MANAGER'], permissions: ['users:manage'] });
      await expect(
        service.assignRole(manager.sub, { roleCode: 'SUPER_ADMIN', branchId: BRANCH_A }, manager),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Inventory BFLA (A-01)', () => {
    it('blocks OUT_WASTE when user only has inventory:entry:create without inventory:adjust', async () => {
      const service = new InventoryService({} as never, {} as never, {} as never);
      const operator = makeActor({
        roles: ['WAREHOUSE_OPERATOR'],
        permissions: ['inventory:read', 'inventory:entry:create'],
      });

      await expect(
        service.registerMovement(
          {
            warehouseId: '22222222-2222-4222-8222-222222222201',
            productId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
            movementType: 'OUT_WASTE',
            quantity: 2,
            reason: 'Merma',
          },
          operator,
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('POS Financial Integrity (A-01, A-06, M-02)', () => {
    it('blocks CASH_OUT drawer withdrawal without pos:drawer:withdraw permission', async () => {
      const service = new PosService({} as never, {} as never, {} as never, {} as never);
      const limitedCashier = makeActor({ permissions: ['pos:session:open', 'pos:sale:create'] });

      await expect(
        service.addCashDrawerMovement(
          'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
          { movementType: 'CASH_OUT', amount: 5000, reason: 'Retiro' },
          limitedCashier,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('blocks voidSale on a CLOSED cash session', async () => {
      const fakeClient = {
        query: jest.fn().mockResolvedValue({
          rows: [
            {
              id: 'sale-1',
              receipt_number: 'BOL-000100001',
              status: 'COMPLETED',
              branch_id: BRANCH_A,
              warehouse_id: 'wh-1',
              session_status: 'CLOSED',
            },
          ],
        }),
      };
      const fakeDb = {
        withTransaction: jest.fn(async (fn: (c: unknown) => Promise<unknown>) => fn(fakeClient)),
      };
      const service = new PosService(fakeDb as never, { log: jest.fn() } as never, {} as never, {} as never);
      const supervisor = makeActor({ roles: ['SUPERVISOR'], permissions: ['pos:sale:read', 'pos:sale:void'] });

      await expect(service.voidSale('sale-1', { reason: 'Error' }, supervisor)).rejects.toThrow(BadRequestException);
    });
  });

  describe('Authenticated SSE Stream Tickets (C-01)', () => {
    it('rejects unauthenticated SSE stream connections and enforces single-use tickets', async () => {
      const jwtService = new JwtService({ secret: getJwtAccessSecret() });
      const fakeBus = { realtimeStream$: { pipe: jest.fn().mockReturnValue({}) } };
      const controller = new EventsController({} as never, fakeBus as never, jwtService);

      const unauthReq = { headers: {}, cookies: {} } as never;
      await expect(controller.stream(undefined, unauthReq)).rejects.toThrow(UnauthorizedException);

      const cashier = makeActor({ permissions: ['pos:sale:read'] });
      const { ticket } = controller.createStreamTicket(cashier);
      expect(ticket).toHaveLength(64);

      // First use succeeds
      await expect(controller.stream(ticket, unauthReq)).resolves.toBeDefined();
      // Replay of same ticket fails
      await expect(controller.stream(ticket, unauthReq)).rejects.toThrow(UnauthorizedException);
    });
  });
});
