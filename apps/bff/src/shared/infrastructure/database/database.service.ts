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
    const isProd = process.env.NODE_ENV === 'production';
    const connectionString = process.env.DATABASE_URL?.trim();

    if (!connectionString) {
      throw new Error(
        'FATAL SECURITY ERROR: DATABASE_URL must be configured via environment variables (no hardcoded credentials).',
      );
    }

    const useSsl = isProd && !connectionString.includes('localhost') && !connectionString.includes('127.0.0.1');
    const sslConfig = useSsl
      ? process.env.DATABASE_SSL_CA
        ? { ca: process.env.DATABASE_SSL_CA, rejectUnauthorized: true }
        : { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false' }
      : undefined;

    this.pool = new Pool({
      connectionString,
      ...(sslConfig ? { ssl: sslConfig } : {}),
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
      await this.ensureInitialUsersSeeded();
    } catch (err) {
      this.logger.error(`PostgreSQL initialization failed: ${(err as Error).message}`);
      if (process.env.NODE_ENV === 'production') {
        throw err;
      }
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  private async ensureSchemaAndSeeds(): Promise<void> {
    const candidates = [
      path.resolve(process.cwd(), 'db-init'),
      path.resolve(process.cwd(), '../../local-dev/db-init'),
    ];
    const dir = candidates.find((d) => fs.existsSync(d));
    if (!dir) {
      this.logger.warn('db-init directory not found; skipping automatic SQL bootstrap');
      return;
    }

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename VARCHAR(120) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const appliedRes = await this.pool.query<{ filename: string }>(`SELECT filename FROM schema_migrations`);
    const appliedSet = new Set(appliedRes.rows.map((r) => r.filename));

    const hasBranches = await this.pool.query<{ exists: boolean }>(
      `SELECT to_regclass('public.branches') IS NOT NULL AS exists`,
    );
    if (hasBranches.rows[0]?.exists && appliedSet.size === 0) {
      for (const legacy of ['01_schema.sql', '02_seed.sql', '03_more_products.sql']) {
        await this.pool.query(
          `INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING`,
          [legacy],
        );
        appliedSet.add(legacy);
      }
    }

    const sqlFiles = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of sqlFiles) {
      if (appliedSet.has(file)) continue;
      this.logger.log(`Applying SQL migration: ${file}`);
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      await this.pool.query(sql);
      await this.pool.query(`INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING`, [file]);
    }
    this.logger.log('PostgreSQL schema migrations are up to date.');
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
   * Executes a PostgreSQL ACID transaction with Row-Level Security (RLS) scoped to `tenantId`.
   */
  async withTenantTransaction<T>(tenantId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.withTransaction(async (client) => {
      await client.query(`SELECT set_config('app.current_tenant_id', $1, true)`, [tenantId]);
      return fn(client);
    });
  }

  /**
   * Bootstraps initial accounts strictly from environment variables (zero hardcoded passwords in source code):
   * - Production / Staging / Local: set INITIAL_ADMIN_EMAIL + INITIAL_ADMIN_PASSWORD (and optional INITIAL_ADMIN_PIN).
   * - Local demo multi-role seed: set ALLOW_DEMO_SEED=true + DEMO_SEED_PASSWORD (and optional DEMO_SEED_PIN) in .env.
   */
  private async ensureInitialUsersSeeded(): Promise<void> {
    const countRes = await this.pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    if (Number(countRes.rows[0]?.count ?? 0) > 0) {
      return;
    }

    const branchId = '11111111-1111-4111-8111-111111111101';
    const isProd = process.env.NODE_ENV === 'production';

    if (process.env.INITIAL_ADMIN_EMAIL && process.env.INITIAL_ADMIN_PASSWORD) {
      this.logger.log('Bootstrapping initial SUPER_ADMIN account from environment variables...');
      const passwordHash = await this.passwordHasher.hash(process.env.INITIAL_ADMIN_PASSWORD);
      const pinHash = process.env.INITIAL_ADMIN_PIN
        ? await this.passwordHasher.hash(process.env.INITIAL_ADMIN_PIN)
        : null;

      await this.withTransaction(async (client) => {
        const userRes = await client.query<{ id: string }>(
          `INSERT INTO users (email, username, full_name, password_hash, supervisor_pin_hash)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (email) DO NOTHING
           RETURNING id`,
          [
            process.env.INITIAL_ADMIN_EMAIL!.trim().toLowerCase(),
            (process.env.INITIAL_ADMIN_USERNAME || 'admin').trim(),
            (process.env.INITIAL_ADMIN_NAME || 'Administrador General').trim(),
            passwordHash,
            pinHash,
          ],
        );
        const userId = userRes.rows[0]?.id;
        if (!userId) return;
        await client.query(
          `INSERT INTO user_preferences (user_id, theme_mode, font_scale) VALUES ($1, 'system', 1.00) ON CONFLICT DO NOTHING`,
          [userId],
        );
        await client.query(
          `INSERT INTO user_roles (user_id, role_id, branch_id)
           SELECT $1, r.id, $2 FROM roles r WHERE r.code = 'SUPER_ADMIN' ON CONFLICT DO NOTHING`,
          [userId, branchId],
        );
      });
      return;
    }

    const demoSeedPassword = process.env.DEMO_SEED_PASSWORD?.trim();
    const allowDemoSeed = !isProd && process.env.ALLOW_DEMO_SEED === 'true' && Boolean(demoSeedPassword);
    if (!allowDemoSeed) {
      this.logger.warn(
        'No users found in DB. Set INITIAL_ADMIN_EMAIL + INITIAL_ADMIN_PASSWORD (or ALLOW_DEMO_SEED=true + DEMO_SEED_PASSWORD in local .env) to bootstrap accounts.',
      );
      return;
    }

    const demoPin = process.env.DEMO_SEED_PIN?.trim() || null;
    this.logger.warn('Seeding local development demo users from DEMO_SEED_PASSWORD environment variable...');
    const demoUsers = [
      {
        email: 'admin@bazar.cl',
        username: 'admin',
        fullName: 'Administrador General',
        password: process.env.DEMO_ADMIN_PASSWORD?.trim() || demoSeedPassword!,
        pin: demoPin,
        roleCode: 'SUPER_ADMIN',
      },
      {
        email: 'supervisor@bazar.cl',
        username: 'supervisor',
        fullName: 'Camila Rojas (Supervisor)',
        password: process.env.DEMO_SUPERVISOR_PASSWORD?.trim() || demoSeedPassword!,
        pin: demoPin,
        roleCode: 'SUPERVISOR',
      },
      {
        email: 'cajero@bazar.cl',
        username: 'cajero1',
        fullName: 'Matías Soto (Cajero)',
        password: process.env.DEMO_CASHIER_PASSWORD?.trim() || demoSeedPassword!,
        pin: null,
        roleCode: 'CASHIER',
      },
      {
        email: 'bodega@bazar.cl',
        username: 'bodega1',
        fullName: 'Diego Muñoz (Bodeguero)',
        password: process.env.DEMO_WAREHOUSE_PASSWORD?.trim() || demoSeedPassword!,
        pin: null,
        roleCode: 'WAREHOUSE_OPERATOR',
      },
    ];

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

    this.logger.log('Local development demo users seeded successfully.');
  }
}
