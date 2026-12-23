# Kora POS Local PC — Instalación en el Computador del Cliente

Esta modalidad permite instalar **Kora POS directamente en el PC del negocio** (Plan Local PC), garantizando:
- **Soberanía total de datos:** todas las ventas, productos, inventario y cierres de caja viven físicamente en el computador del local.
- **Operación 100% sin Internet:** si se corta la conexión en el barrio, la caja sigue funcionando normalmente.
- **Respaldo automático diario:** copia rotativa de los últimos 30 días hacia una carpeta local, pendrive USB o carpeta sincronizada con Google Drive / OneDrive.
- **Costo de nube \$0:** ideal para almacenes de barrio, bazares y minimarkets.

---

## Requisitos en el PC del Cliente
- Windows 10/11 o macOS con **4 GB RAM** (recomendado 8 GB) y **Docker Desktop** instalado.
- Impresora térmica 80mm instalada como impresora predeterminada del sistema (opcional) y lector de código de barras USB (Plug & Play).

## Instalación en 2 Pasos

### En macOS
1. Haz doble clic en `local-pc/iniciar-kora-pc.command` (o ejecuta `bash local-pc/iniciar-kora-pc.command`).
2. En el primer arranque, el instalador genera automáticamente claves criptográficas únicas para ese PC en `local-dev/.env` (nunca reutiliza contraseñas entre locales), levanta la base de datos y abre Kora POS.

### En Windows
1. Haz doble clic en `local-pc\iniciar-kora-pc.bat`.
2. El instalador genera claves únicas para ese equipo, inicia el stack `kora-pos` y verifica que la caja responda en `http://localhost:3001/api/v1/health/ready`.

---

## Respaldo Automático de Registros (USB / Google Drive / Carpeta Local)

Para respaldar toda la base de datos PostgreSQL del cliente en 1 comando (o programarlo diariamente con el Programador de Tareas de Windows / `cron` en macOS):

- **macOS / Linux:**
  ```bash
  # Guarda en ./local-pc/backups (o apunta BACKUP_DIR a un pendrive o carpeta de Google Drive)
  BACKUP_DIR="$HOME/Google Drive/Respaldos-KoraPOS" bash local-pc/backup-db.sh
  ```
- **Windows (PowerShell):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\local-pc\backup-db.ps1 -BackupDir "D:\Respaldos-KoraPOS"
  ```

Además, dentro de la app en **Ajustes → Mis Registros y Respaldos**, el dueño puede descargar en 1 clic sus **Ventas (Excel/CSV)**, **Inventario (CSV)**, **Arqueos Z (CSV)** y el **Respaldo Completo (JSON)** en cualquier momento.
