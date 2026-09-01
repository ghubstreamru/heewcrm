#!/bin/bash
# =====================================================
# Heew CRM — Redis + SSO (Grafana OIDC) setup
# Run as root on target server via SSH
# =====================================================
set -euo pipefail

echo "=== [1/7] Installing Redis ==="
apt-get update -qq
apt-get install -y redis-server

echo "=== [2/7] Configuring Redis (bind 127.0.0.1, requirepass) ==="
REDIS_PASS=$(openssl rand -hex 24)
sed -i 's/^bind .*/bind 127.0.0.1/' /etc/redis/redis.conf
sed -i 's/^# requirepass .*/requirepass '"$REDIS_PASS"'/' /etc/redis/redis.conf
grep -q '^requirepass' /etc/redis/redis.conf || echo "requirepass $REDIS_PASS" >> /etc/redis/redis.conf
systemctl enable redis-server
systemctl restart redis-server

echo "=== [3/7] Verifying Redis ==="
redis-cli -a "$REDIS_PASS" --no-auth-warning ping

echo "=== [4/7] Generating SSO secrets ==="
GRAFANA_SECRET=$(openssl rand -hex 32)
BACKOFFICE_SECRET=$(openssl rand -hex 32)
PORTAL_SECRET=$(openssl rand -hex 32)

echo "=== [5/7] Updating /opt/crm/.env ==="
cd /opt/crm

# Remove old entries if present
sed -i '/^REDIS_URL=/d' .env
sed -i '/^HEEW_REDIS_ENABLED=/d' .env
sed -i '/^SSO_ISSUER=/d' .env
sed -i '/^GRAPHANA_SSO_CLIENT_SECRET=/d' .env
sed -i '/^BACKOFFICE_SSO_CLIENT_SECRET=/d' .env
sed -i '/^PORTAL_SSO_CLIENT_SECRET=/d' .env

# Append new entries
cat >> .env <<EOF

# Redis cache
REDIS_URL=redis://:${REDIS_PASS}@127.0.0.1:6379
HEEW_REDIS_ENABLED=1

# SSO / OpenID Connect
SSO_ISSUER=https://heew.ru
GRAPHANA_SSO_CLIENT_SECRET=${GRAFANA_SECRET}
BACKOFFICE_SSO_CLIENT_SECRET=${BACKOFFICE_SECRET}
PORTAL_SSO_CLIENT_SECRET=${PORTAL_SECRET}
EOF

echo "=== [6/7] Restarting backend ==="
pm2 restart crm-backend
sleep 3
pm2 logs crm-backend --lines 20 --nostream

echo "=== [7/7] Verifying ==="
# Health check
curl -sf http://127.0.0.1:5000/api/admin/system/health -H "Authorization: Bearer $(grep METRICS_TOKEN .env | cut -d= -f2)" | head -c 500
echo ""

# Redis in telemetry
curl -sf http://127.0.0.1:5000/api/admin/telemetry/metrics -H "Authorization: Bearer $(grep METRICS_TOKEN .env | cut -d= -f2)" | grep -o '"connected":[a-z]*' || echo "(check metrics manually)"

# SSO discovery endpoint
curl -sf https://heew.ru/.well-known/openid-configuration 2>/dev/null | head -c 200 || echo "(SSO discovery not reachable from server — check externally)"

echo ""
echo "=== DONE ==="
echo "Redis password: $REDIS_PASS"
echo "Grafana SSO secret: $GRAFANA_SECRET"
echo "Backoffice SSO secret: $BACKOFFICE_SECRET"
echo "Portal SSO secret: $PORTAL_SECRET"
echo ""
echo "NEXT STEP: Configure Grafana OAuth (see below)"
