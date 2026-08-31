import fs from 'fs';
import path from 'path';
import https from 'https';
import http from 'http';
import { execSync } from 'child_process';

const TARGET_DIR = 'C:/Users/heew/OneDrive/Рабочий стол/localhost/monitoring-bin';
const GRAFANA_SSO_CLIENT_SECRET =
  process.env.GRAFANA_SSO_CLIENT_SECRET || 'dev-local-grafana-sso-secret';

function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    client.get(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } }, (res) => {
      if (res.statusCode === 301 || res.statusCode === 302 || res.statusCode === 307) {
        return downloadFile(res.headers.location, dest).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        return reject(new Error(`Failed to download ${url} (Status ${res.statusCode})`));
      }
      const file = fs.createWriteStream(dest);
      res.pipe(file);
      file.on('finish', () => {
        file.close(resolve);
      });
    }).on('error', reject);
  });
}

function unzipFile(zipPath, destDir) {
  if (!fs.existsSync(destDir)) {
    fs.mkdirSync(destDir, { recursive: true });
  }
  const cmd = `tar -xf "${zipPath}" -C "${destDir}"`;
  execSync(cmd, { stdio: 'inherit' });
}

async function main() {
  console.log('====================================================');
  console.log('=== Установка Prometheus, Loki и Grafana на Windows ===');
  console.log('====================================================\n');

  if (!fs.existsSync(TARGET_DIR)) {
    fs.mkdirSync(TARGET_DIR, { recursive: true });
  }

  // 1. Prometheus
  const promDir = path.join(TARGET_DIR, 'prometheus');
  const promExe = path.join(promDir, 'prometheus.exe');
  if (!fs.existsSync(promExe)) {
    console.log('1/3. Скачивание и распаковка Prometheus v2.49.1...');
    const promZip = path.join(TARGET_DIR, 'prometheus.zip');
    await downloadFile('https://github.com/prometheus/prometheus/releases/download/v2.49.1/prometheus-2.49.1.windows-amd64.zip', promZip);
    const tempExtract = path.join(TARGET_DIR, 'prom_temp');
    unzipFile(promZip, tempExtract);
    const subFolder = fs.readdirSync(tempExtract).find(f => f.startsWith('prometheus'));
    if (subFolder) {
      if (!fs.existsSync(promDir)) fs.mkdirSync(promDir, { recursive: true });
      const src = path.join(tempExtract, subFolder);
      for (const item of fs.readdirSync(src)) {
        fs.renameSync(path.join(src, item), path.join(promDir, item));
      }
    }
    fs.rmSync(tempExtract, { recursive: true, force: true });
    fs.unlinkSync(promZip);
    console.log('✓ Prometheus успешно установлен в:', promDir);
  } else {
    console.log('✓ Prometheus уже установлен в:', promDir);
  }

  // 2. Loki
  const lokiDir = path.join(TARGET_DIR, 'loki');
  const lokiExe = path.join(lokiDir, 'loki.exe');
  if (!fs.existsSync(lokiExe)) {
    console.log('\n2/3. Скачивание и распаковка Grafana Loki v2.9.4...');
    const lokiZip = path.join(TARGET_DIR, 'loki.zip');
    await downloadFile('https://github.com/grafana/loki/releases/download/v2.9.4/loki-windows-amd64.exe.zip', lokiZip);
    unzipFile(lokiZip, lokiDir);
    const rawExe = path.join(lokiDir, 'loki-windows-amd64.exe');
    if (fs.existsSync(rawExe)) {
      fs.renameSync(rawExe, lokiExe);
    }
    fs.unlinkSync(lokiZip);
    console.log('✓ Loki успешно установлен в:', lokiDir);
  } else {
    console.log('✓ Loki уже установлен в:', lokiDir);
  }

  // 3. Grafana
  const grafanaDir = path.join(TARGET_DIR, 'grafana');
  const grafanaExe = path.join(grafanaDir, 'bin', 'grafana-server.exe');
  if (!fs.existsSync(grafanaExe)) {
    console.log('\n3/3. Скачивание и распаковка Grafana v10.3.3...');
    const grafanaZip = path.join(TARGET_DIR, 'grafana.zip');
    await downloadFile('https://dl.grafana.com/oss/release/grafana-10.3.3.windows-amd64.zip', grafanaZip);
    const tempExtract = path.join(TARGET_DIR, 'grafana_temp');
    unzipFile(grafanaZip, tempExtract);
    const subFolder = fs.readdirSync(tempExtract).find(f => f.startsWith('grafana'));
    if (subFolder) {
      if (!fs.existsSync(grafanaDir)) fs.mkdirSync(grafanaDir, { recursive: true });
      const src = path.join(tempExtract, subFolder);
      for (const item of fs.readdirSync(src)) {
        fs.renameSync(path.join(src, item), path.join(grafanaDir, item));
      }
    }
    fs.rmSync(tempExtract, { recursive: true, force: true });
    fs.unlinkSync(grafanaZip);
    console.log('✓ Grafana успешно установлена в:', grafanaDir);
  } else {
    console.log('✓ Grafana уже установлена в:', grafanaDir);
  }

  // 4. Копирование и настройка конфигураций
  console.log('\n4. Настройка конфигураций и дашбордов...');

  // Prometheus config
  const promYml = `global:
  scrape_interval: 10s
  evaluation_interval: 10s

scrape_configs:
  - job_name: 'heew-crm'
    metrics_path: '/metrics'
    static_configs:
      - targets: ['127.0.0.1:5000']
        labels:
          app: 'heew-crm'
          env: 'local'
`;
  fs.writeFileSync(path.join(promDir, 'prometheus.yml'), promYml, 'utf8');

  // Loki config
  const lokiYml = `auth_enabled: false

server:
  http_listen_port: 3100
  grpc_listen_port: 9096

common:
  instance_addr: 127.0.0.1
  path_prefix: C:/Users/heew/OneDrive/Рабочий стол/localhost/monitoring-bin/loki/data
  storage:
    filesystem:
      chunks_directory: C:/Users/heew/OneDrive/Рабочий стол/localhost/monitoring-bin/loki/data/chunks
      rules_directory: C:/Users/heew/OneDrive/Рабочий стол/localhost/monitoring-bin/loki/data/rules
  replication_factor: 1
  ring:
    kvstore:
      store: inmemory

schema_config:
  configs:
    - from: 2020-10-24
      store: tsdb
      object_store: filesystem
      schema: v13
      index:
        prefix: index_
        period: 24h
`;
  fs.writeFileSync(path.join(lokiDir, 'loki-config.yml'), lokiYml, 'utf8');

  // Grafana Provisioning
  const grafanaProvDir = path.join(grafanaDir, 'conf', 'provisioning');
  const grafanaDsDir = path.join(grafanaProvDir, 'datasources');
  const grafanaDashDir = path.join(grafanaProvDir, 'dashboards');
  const grafanaDashJsonDir = path.join(grafanaDir, 'dashboards');

  fs.mkdirSync(grafanaDsDir, { recursive: true });
  fs.mkdirSync(grafanaDashDir, { recursive: true });
  fs.mkdirSync(grafanaDashJsonDir, { recursive: true });

  const dsYml = `apiVersion: 1
datasources:
  - name: Prometheus
    type: prometheus
    access: proxy
    url: http://127.0.0.1:9090
    isDefault: true
    editable: true
    jsonData:
      timeInterval: 10s

  - name: Loki
    type: loki
    access: proxy
    url: http://127.0.0.1:3100
    isDefault: false
    editable: true
`;
  fs.writeFileSync(path.join(grafanaDsDir, 'datasources.yml'), dsYml, 'utf8');

  const dashProvYml = `apiVersion: 1
providers:
  - name: 'Heew CRM'
    orgId: 1
    folder: 'Heew CRM'
    type: file
    disableDeletion: false
    editable: true
    options:
      path: C:/Users/heew/OneDrive/Рабочий стол/localhost/monitoring-bin/grafana/dashboards
`;
  fs.writeFileSync(path.join(grafanaDashDir, 'dashboards.yml'), dashProvYml, 'utf8');

  // Копирование 3 мастер-дашбордов
  const sourceDashboards = 'C:/Users/heew/OneDrive/Рабочий стол/CRM/deploy/monitoring/grafana/dashboards';
  if (fs.existsSync(sourceDashboards)) {
    for (const f of fs.readdirSync(sourceDashboards)) {
      fs.copyFileSync(path.join(sourceDashboards, f), path.join(grafanaDashJsonDir, f));
    }
  }

  // Настройка порта Grafana (порт 3002) в custom.ini
  const grafanaIni = `[server]
http_port = 3002
domain = localhost
root_url = http://localhost:3002/

[security]
admin_user = admin
admin_password = admin
allow_embedding = true

[auth.anonymous]
enabled = false

[auth.generic_oauth]
enabled = true
name = Heew CRM SSO
allow_sign_up = true
auto_login = false
client_id = grafana-sso-client
client_secret = ${GRAFANA_SSO_CLIENT_SECRET}
scopes = openid profile email crm.roles
auth_url = http://localhost:5000/api/oauth/authorize
token_url = http://127.0.0.1:5000/api/oauth/token
api_url = http://127.0.0.1:5000/api/oauth/userinfo
role_attribute_path = contains(crm_roles[*], 'super_admin') && 'Admin' || contains(crm_roles[*], 'admin') && 'Editor' || 'Viewer'
login_attribute_path = preferred_username || email || name
name_attribute_path = name
email_attribute_path = email
id_token_attribute_name = id_token
tls_skip_verify_insecure = true

[dashboards]
default_home_dashboard_path = C:/Users/heew/OneDrive/Рабочий стол/localhost/monitoring-bin/grafana/dashboards/01-heew-golden-signals.json
`;
  fs.writeFileSync(path.join(grafanaDir, 'conf', 'custom.ini'), grafanaIni, 'utf8');

  console.log('✓ Все конфигурации и дашборды успешно настроены!');
}

main().catch((err) => {
  console.error('Ошибка установки:', err);
  process.exit(1);
});
