#!/usr/bin/python3
import os
import shutil
import subprocess

print("Starting deployment...")

# Copy backend and frontend build artifacts to deploy directory
print("Copying application files to deploy_bundle...")
os.makedirs('deploy_bundle', exist_ok=True)

for d in ['dist', 'src-server', 'public']:
    if os.path.isdir(d):
        shutil.copytree(d, os.path.join('deploy_bundle', d), dirs_exist_ok=True)

for f in ['server.js', 'package.json', 'package-lock.json', 'README.md']:
    if os.path.isfile(f):
        shutil.copy2(f, os.path.join('deploy_bundle', f))

print("Deployment bundle ready in ./deploy_bundle!")
