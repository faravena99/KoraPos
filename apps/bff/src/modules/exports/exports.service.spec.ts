import { AuthenticatedUser } from '../../shared/infrastructure/security/auth-types';
import { buildCsv, escapeCsvCell, ExportsService } from './exports.service';

describe('ExportsService & CSV Security', () => {
  it('neutralizes CSV Formula Injection payloads (=, +, -, @)', () => {
    expect(escapeCsvCell('=CMD|"/C calc"!A0')).toBe(`"'=CMD|""/C calc""!A0"`);
    expect(escapeCsvCell('+1+1')).toBe("'+1+1");
    expect(escapeCsvCell('-100')).toBe("'-100");
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell('Coca-Cola 3L')).toBe('Coca-Cola 3L');
  });

  it('builds UTF-8 BOM CSV compatible with Spanish Excel', () => {
    const csv = buildCsv(['Producto', 'Precio'], [['Pan Hallulla, fresco', 1800]]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Producto,Precio\r\n"Pan Hallulla, fresco",1800\r\n');
  });

  it('exports full portable JSON backup scoped to actor branches and records audit log', async () => {
    const fakeDb = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
    };
    const fakeAudit = { log: jest.fn().mockResolvedValue(undefined) };
    const service = new ExportsService(fakeDb as never, fakeAudit as never);

    const branchManager: AuthenticatedUser = {
      sub: 'user-1',
      email: 'mgr@bazar.cl',
      username: 'mgr',
      fullName: 'Gerente Local',
      roles: ['BRANCH_MANAGER'],
      permissions: ['reports:read'],
      branchIds: ['11111111-1111-4111-8111-111111111101'],
    };

    const backup = await service.exportFullBackup(branchManager);
    expect(backup.schemaVersion).toBe('kora-pos-backup-v1');
    expect(backup.exportedBy.username).toBe('mgr');
    expect(fakeAudit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: 'user-1',
        action: 'DATA_BACKUP_EXPORTED',
      }),
    );
    // Verifies branch filtering parameter was passed to branch-scoped queries
    expect(fakeDb.query).toHaveBeenCalledWith(
      expect.stringContaining('ANY($1::uuid[])'),
      [branchManager.branchIds],
    );
  });
});
