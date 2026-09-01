#!/bin/bash
# =====================================================
# Heew CRM — Grafana SSO (OIDC) Docker Compose config
# Run AFTER server-setup-redis-sso.sh on the same server
# =====================================================
set -euo pipefail

GRAFANA_SSO_CLIENT_SECRET="${1:?Pass GRAPHANA_SSO_CLIENT_SECRET from previous script output}"

cd /opt/heew-monitoring

# Backup current compose
cp docker-compose.monitoring.yml docker-compose.monitoring.yml.bak.$(date +%s)

# Add GF_AUTH_GENERIC_OAUTH_* env vars to grafana service
# Use python3 for reliable YAML editing
python3 - <<PYEOF
import yaml, sys

with open('docker-compose.monitoring.yml') as f:
    data = yaml.safe_load(f)

svc = data['services']['grafana']
env = svc.get('environment', [])
if isinstance(env, dict):
    env = [f"{k}={v}" for k, v in env.items()]

# Remove old OAuth entries
env = [e for e in env if not e.startswith('GF_AUTH_GENERIC_OAUTH_')]

# Add new OAuth entries
env += [
    'GF_AUTH_DISABLE_LOGIN_FORM=true',
    'GF_AUTH_ANONYMOUS_ENABLED=false',
    'GF_AUTH_GENERIC_OAUTH_ENABLED=true',
    'GF_AUTH_GENERIC_OAUTH_NAME=Heew CRM SSO',
    'GF_AUTH_GENERIC_OAUTH_ALLOW_SIGN_UP=true',
    'GF_AUTH_GENERIC_OAUTH_AUTO_LOGIN=true',
    'GF_AUTH_GENERIC_OAUTH_CLIENT_ID=grafana-sso-client',
    f'GF_AUTH_GENERIC_OAUTH_CLIENT_SECRET={GRAFANA_SSO_CLIENT_SECRET}',
    'GF_AUTH_GENERIC_OAUTH_SCOPES=openid profile email crm.roles',
    'GF_AUTH_GENERIC_OAUTH_AUTH_URL=https://heew.ru/api/oauth/authorize',
    'GF_AUTH_GENERIC_OAUTH_TOKEN_URL=https://heew.ru/api/oauth/token',
    'GF_AUTH_GENERIC_OAUTH_API_URL=https://heew.ru/api/oauth/userinfo',
    'GF_AUTH_GENERIC_OAUTH_ROLE_ATTRIBUTE_PATH=contains(crm_roles[*], '\''super_admin'\'') && '\''Admin'\'' || contains(crm_roles[*], '\''admin'\'') && '\''Editor'\'' || '\''Viewer'\''',
    'GF_AUTH_GENERIC_OAUTH_LOGIN_ATTRIBUTE_PATH=preferred_username || email || name',
    'GF_AUTH_GENERIC_OAUTH_NAME_ATTRIBUTE_PATH=name',
    'GF_AUTH_GENERIC_OAUTH_EMAIL_ATTRIBUTE_PATH=email',
    'GF_AUTH_GENERIC_OAUTH_ID_TOKEN_ATTRIBUTE_NAME=id_token',
    'GF_AUTH_GENERIC_OAUTH_TLS_SKIP_VERIFY_INSECURE=true',
    'GF_AUTH_SIGNOUT_REDIRECT_URL=https://heew.ru/api/oauth/logout',
]

svc['environment'] = env

with open('docker-compose.monitoring.yml', 'w') as f:
    yaml.dump(data, f, default_flow_style=False, allow_unicode=True, sort_keys=False)

print('Grafana OAuth env vars written successfully.')
PYEOF

echo "=== Restarting Grafana ==="
docker compose -f docker-compose.monitoring.yml restart grafana
sleep 5
docker compose -f docker-compose.monitoring.yml ps grafana

echo ""
echo "=== DONE ==="
echo "Grafana SSO: https://grafana.heew.ru → 'Heew CRM SSO' button"
echo "Redirect URI in Heew OAuth clients: https://grafana.heew.ru/login/generic_oauth"
