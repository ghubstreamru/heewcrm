module.exports = {
  apps: [
    {
      name: "crm-backend",
      cwd: "/opt/crm",
      script: "/opt/crm/server.js",
      node_args: "--env-file=/opt/crm/.env",
      instances: 1,
      autorestart: true,
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
      },
      out_file: "/var/log/heew/crm-backend.log",
      error_file: "/var/log/heew/crm-backend-error.log",
      time: true,
    },
  ],
};
