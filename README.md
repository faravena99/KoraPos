# ITDigital POS & Warehouse Platform

Plataforma **BFF-First** para bazar, minimarket o supermercado, diseñada con **PostgreSQL en 3ra Forma Normal (3NF)**, **NestJS (Arquitectura Hexagonal)**, **Expo (React Native + Web)** con diseño estilo **Apple HIG** (Modo Claro/Oscuro y Dynamic Type) e infraestructura local con **Docker Compose**.

## Estructura del Monorepo

- `local-dev/` — `docker-compose.yml` (PostgreSQL 16, Redis 7, BFF NestJS, Adminer) y scripts SQL en `db-init/` (`01_schema.sql`, `02_seed.sql`).
- `apps/bff/` — Backend for Frontend en NestJS con patrón Hexagonal, RBAC granular, sesiones seguras (scrypt + refresh token rotation), idempotencia, Kardex inmutable y transacciones ACID (`SELECT ... FOR UPDATE`).
- `apps/app/` — Cliente multiplataforma Expo (Web, iOS, Android) con Design System Apple HIG, flujo de Caja POS (QR/Código de Barras + USB HID), flujo de Bodega/Kardex y Panel de Configuración + RBAC.

## Arranque Rápido Local

```bash
# 1. Instalar dependencias del monorepo
npm install

# 2. Levantar PostgreSQL (3NF + seeds), Redis y BFF en Docker
npm run docker:up

# 3. Levantar interfaz Web POS (o usa --ios / --android)
npm run dev:web
```

## Cuentas Demo Iniciales (creadas automáticamente al iniciar el BFF)

| Rol | Usuario | Contraseña | PIN Supervisor |
| :--- | :--- | :--- | :--- |
| Super Administrador | `admin` | `Admin123!` | `1234` |
| Supervisor de Caja | `supervisor` | `Super123!` | `4321` |
| Cajero | `cajero1` | `Cajero123!` | — |
| Bodeguero | `bodega1` | `Bodega123!` | — |
