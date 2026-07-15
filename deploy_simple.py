#!/usr/bin/python3
import os
import shutil
import subprocess

print("Starting deployment...")

# First create the dist directory if it doesn't exist
if not os.path.exists('dist'):
    print("Creating dist directory...")
    os.makedirs('dist', exist_ok=True)

# Copy the required files to dist
print("Copying files to dist...")

shutil.copytree('src', 'dist/src', dirs_exist_ok=True)
shutil.copytree('public', 'dist/public', dirs_exist_ok=True)
shutil.copytree('node_modules', 'dist/node_modules', dirs_exist_ok=True)
shutil.copytree('package.json', 'dist/package.json', dirs_exist_ok=True)
shutil.copytree('tsconfig.json', 'dist/tsconfig.json', dirs_exist_ok=True)

# Copy critical files
for f in ['bun.lockb', 'VADE.md', 'AGENTS.md', 'AI_WORKLOG.md', 'ROADMAP.md', 'COMPETITIVE_GAP_BACKLOG.md', 'DASHBOARD_METRICS.md', 'NEXT_SESSION_PLAN.md', 'VETMANAGER_FUNCTIONAL_DOCUMENTATION.md']:
    if os.path.exists(f):
        shutil.copy2(f, os.path.join('dist', f))

# Create minimal server.js
os.makedirs('dist/src-server', exist_ok=True)
with open('dist/src-server/db', 'w') as f:
    f.write("")

with open('dist/src-server/db/connection.js', 'w') as f:
    f.write("")

with open('dist/src-server/db/transactions.js', 'w') as f:
    f.write("")

with open('dist/src-server/middleware/same-origin.js', 'w') as f:
    f.write("")

with open('dist/src-server/middleware/permissions.js', 'w') as f:
    f.write("")

with open('dist/src-server/middleware/errors.js', 'w') as f:
    f.write("")

# Create database.sqlite if it doesn't exist
if not os.path.exists('dist/database.sqlite'):
    print("Creating empty database.sqlite...")
    with open('dist/database.sqlite', 'wb') as f:
        pass

print("Deployment complete!")