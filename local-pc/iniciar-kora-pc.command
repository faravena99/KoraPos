#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$REPO_ROOT/local-dev/.env"

echo "=========================================="
echo "   Kora POS Local PC - Inicio Rápido"
echo "=========================================="

if [ ! -f "$ENV_FILE" ]; then
  echo "[1/3] Generando claves criptográficas únicas para este PC..."
  PG_PASS="$(openssl rand -hex 20)"
  RD_PASS="$(openssl rand -hex 20)"
  JWT_ACC="$(openssl rand -hex 32)"
  JWT_REF="$(openssl rand -hex 32)"
  INIT_PASS="$(openssl rand -base64 12 | tr -dc 'A-Za-z0-9' | head -c 12)A1!"

  cat > "$ENV_FILE" <<EOF
POSTGRES_DB=pos_platform
POSTGRES_USER=pos_admin
POSTGRES_PASSWORD=$PG_PASS
POSTGRES_PORT=5432
REDIS_PORT=6379
REDIS_PASSWORD=$RD_PASS
BFF_PORT=3001
JWT_ACCESS_SECRET=$JWT_ACC
JWT_REFRESH_SECRET=$JWT_REF
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL_DAYS=7
CORS_ORIGINS=http://localhost:8081,http://localhost:19006,http://localhost:3000
COOKIE_SECURE=false
ALLOW_DEMO_SEED=false
INITIAL_ADMIN_EMAIL=admin@local.korapos
INITIAL_ADMIN_USERNAME=admin
INITIAL_ADMIN_NAME=Dueño del Local
INITIAL_ADMIN_PASSWORD=$INIT_PASS
EOF
  chmod 600 "$ENV_FILE"
  echo ""
  echo ">>> CUENTA ADMINISTRADOR INICIAL CREADA PARA ESTE PC <<<"
  echo "    Usuario:    admin"
  echo "    Contraseña: $INIT_PASS"
  echo "    (Guárdala en un lugar seguro y cámbiala luego en Ajustes)"
  echo ""
fi

echo "[2/3] Iniciando contenedores kora-pos..."
docker compose -f "$REPO_ROOT/local-dev/docker-compose.yml" up -d --build

echo "[3/3] Esperando a que Kora POS BFF esté listo..."
for _ in $(seq 1 30); do
  if curl -fsS http://localhost:3001/api/v1/health/ready >/dev/null 2>&1; then
    echo "Kora POS Local listo en http://localhost:3001/api/v1"
    exit 0
  fi
  sleep 2
done

echo "Aviso: El BFF sigue iniciando. Revisa con: docker logs kora-pos-bff"
