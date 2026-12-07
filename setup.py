#!/usr/bin/env python3
"""Register Doubt Bot's native host for Google Chrome on Linux."""
import getpass
import json
import os
from pathlib import Path
import re
import sys
import tempfile


def write_private(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, 'w') as stream:
            stream.write(data)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def main():
    if not sys.platform.startswith('linux') or sys.version_info < (3, 10):
        raise SystemExit('This release requires Linux and Python 3.10+.')
    root = Path(__file__).resolve().parent
    host = root / 'backend' / 'native_host.py'
    if not host.is_file():
        raise SystemExit('Native host missing.')
    print('Open chrome://extensions, enable Developer mode, and Load unpacked:')
    print(root / 'extension')
    extension_id = input('Paste the extension ID shown by Chrome: ').strip()
    if not re.fullmatch('[a-p]{32}', extension_id):
        raise SystemExit('Invalid Chrome extension ID.')
    config = Path(os.environ.get('XDG_CONFIG_HOME', str(Path.home() / '.config')))
    manifest = config / 'google-chrome' / 'NativeMessagingHosts' / 'com.doubtbot.backend.json'
    payload = {'name': 'com.doubtbot.backend', 'description': 'Doubt Bot native backend',
               'path': str(host), 'type': 'stdio',
               'allowed_origins': [f'chrome-extension://{extension_id}/']}
    if manifest.exists() and json.loads(manifest.read_text()) != payload:
        print('An existing native-host registration would be replaced.')
        if input('Replace it? [y/N] ').strip().lower() != 'y':
            raise SystemExit('No changes made.')
        backup = manifest.with_suffix('.json.previous')
        if not backup.exists():
            write_private(backup, manifest.read_text())
    host.chmod(host.stat().st_mode | 0o100)
    write_private(manifest, json.dumps(payload, indent=2) + '\n')
    # Match the existing native host's credential location.
    key_path = Path.home() / '.config' / 'doubtbot' / 'gemini.key'
    if key_path.exists():
        key_path.chmod(0o600)
        print('Existing Gemini key retained.')
    else:
        key = getpass.getpass('Gemini API key (Enter to use Mock only): ').strip()
        if key:
            key_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            key_path.parent.chmod(0o700)
            write_private(key_path, key + '\n')
    print('Registered. Reload the extension, refresh a webpage, and test Mock.')


if __name__ == '__main__':
    main()
