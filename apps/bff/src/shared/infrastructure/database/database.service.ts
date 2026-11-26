import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { PasswordHasherService } from '../security/password-hasher.service';

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private readonly pool: Pool;

  constructor(private readonly passwordHasher: PasswordHasherService) {
    const connectionString =
      process.env.DATABASE_URL ||
      'postgresql://pos_admin:pos_local_secret_2026@localhost:5432/pos_platform?schema=public';
    const useSsl = process.env.NODE_ENV === 'production' && !connectionString.includes('localhost');

    this.pool = new Pool({
      connectionString,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 8000,
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.pool.query('SELECT 1');
      this.logger.log('Connected to PostgreSQL');
      await this.ensureSchemaAndSeeds();
      await this.ensureDemoUsersSeeded();
    } catch (err) {
      this.logger.warn(`PostgreSQL connection check skipped/failed at boot: ${(err as Error).message}`);
    }
  }

  private async ensureSchemaAndSeeds(): Promise<void> {
    const check = await this.pool.query<{ exists: boolean }>(
      `SELECT to_regclass('public.branches') IS NOT NULL AS exists`,
    );
    if (check.rows[0]?.exists) return;

    const candidates = [
      path.resolve(process.cwd(), 'db-init'),
      path.resolve(process.cwd(), '../../local-dev/db-init'),
    ];
    const dir = candidates.find((d) => fs.existsSync(d));
    if (!dir) {
      this.logger.warn('db-init directory not found; skipping automatic SQL bootstrap');
      return;
    }

    const sqlFiles = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of sqlFiles) {
      this.logger.log(`Applying SQL bootstrap file: ${file}`);
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      await this.pool.query(sql);
    }
    this.logger.log('3NF PostgreSQL schema & initial seeds applied successfully.');
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, params);
  }

  async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Seeds initial demo accounts with genuine scrypt hashes if no users exist yet.
   * Safe and idempotent across restarts.
   */
  private async ensureDemoUsersSeeded(): Promise<void> {
    const countRes = await this.pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    if (Number(countRes.rows[0]?.count ?? 0) > 0) {
      return;
    }

    this.logger.log('Seeding default platform users (SuperAdmin, Cajero, Bodeguero)...');
    const demoUsers = [
      {
        email: 'admin@bazar.cl',
        username: 'admin',
        fullName: 'Administrador General',
        password: 'Admin123!',
        pin: '1234',
        roleCode: 'SUPER_ADMIN',
      },
      {
        email: 'supervisor@bazar.cl',
        username: 'supervisor',
        fullName: 'Camila Rojas (Supervisor)',
        password: 'Super123!',
        pin: '4321',
        roleCode: 'SUPERVISOR',
      },
      {
        email: 'cajero@bazar.cl',
        username: 'cajero1',
        fullName: 'Matías Soto (Cajero)',
        password: 'Cajero123!',
        pin: null,
        roleCode: 'CASHIER',
      },
      {
        email: 'bodega@bazar.cl',
        username: 'bodega1',
        fullName: 'Diego Muñoz (Bodeguero)',
        password: 'Bodega123!',
        pin: null,
        roleCode: 'WAREHOUSE_OPERATOR',
      },
    ];

    const branchId = '11111111-1111-4111-8111-111111111101';

    await this.withTransaction(async (client) => {
      for (const u of demoUsers) {
        const passwordHash = await this.passwordHasher.hash(u.password);
        const pinHash = u.pin ? await this.passwordHasher.hash(u.pin) : null;

        const userRes = await client.query<{ id: string }>(
          `INSERT INTO users (email, username, full_name, password_hash, supervisor_pin_hash)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (email) DO NOTHING
           RETURNING id`,
          [u.email, u.username, u.fullName, passwordHash, pinHash],
        );

        const userId = userRes.rows[0]?.id;
        if (!userId) continue;

        await client.query(
          `INSERT INTO user_preferences (user_id, theme_mode, font_scale)
           VALUES ($1, 'system', 1.00)
           ON CONFLICT (user_id) DO NOTHING`,
          [userId],
        );

        await client.query(
          `INSERT INTO user_roles (user_id, role_id, branch_id)
           SELECT $1, r.id, $2 FROM roles r WHERE r.code = $3
           ON CONFLICT DO NOTHING`,
          [userId, branchId, u.roleCode],
        );
      }
    });

    this.logger.log('Default demo users seeded successfully.');
  }
}
