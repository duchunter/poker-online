#!/usr/bin/python3 -I
"""Publish a GitHub Actions build to the existing Pip VPS."""
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time

RELEASES = Path('/srv/pip/releases')
NGINX = Path('/etc/pip-web/nginx.conf')
ROOMS = Path('/srv/pip-rooms')
CHECKOUT = '/root/poker/poker-online'
ROOT_LINE = re.compile(rb'(?m)^[ \t]*root (/srv/pip/releases/[\w.-]+);$')


def branch_tip():
    result = subprocess.check_output(
        ['git', '-C', CHECKOUT, 'ls-remote', '--exit-code', 'origin', 'refs/heads/test'],
        text=True, timeout=30)
    return result.split()[0]


def active_release(config):
    matches = list(ROOT_LINE.finditer(config))
    if len(matches) != 1:
        raise ValueError('Expected exactly one Pip web root')
    return Path(os.fsdecode(matches[0][1]))


def fetch(url):
    return subprocess.check_output([
        'curl', '-fsS', '--connect-timeout', '5', '--max-time', '12',
        '--retry', '4', '--retry-connrefused', '--retry-delay', '1', url])


def install(source, target):
    # Same-directory rename allows workerd to keep using the old executable until restart.
    with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as temp:
        try:
            with source.open('rb') as stream:
                shutil.copyfileobj(stream, temp)
            temp.flush()
            os.fchmod(temp.fileno(), target.stat().st_mode & 0o777)
            os.replace(temp.name, target)
        finally:
            Path(temp.name).unlink(missing_ok=True)


def receive(stream, stage):
    total = 0
    with tarfile.open(fileobj=stream, mode='r|gz') as archive:
        for count, entry in enumerate(archive, 1):
            name = Path(entry.name)
            if (name.is_absolute() or '..' in name.parts or not name.parts or
                    (name.parts[0] != 'web' and entry.name not in ('rooms.js', 'workerd'))):
                raise ValueError('Unexpected release path')
            total += entry.size
            if count > 50000 or total > 512 * 1024**2:
                raise ValueError('Release exceeds size limit')
            target = stage / name
            if entry.isdir():
                target.mkdir(parents=True, exist_ok=True)
            elif entry.isfile() and not entry.issparse():
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open('xb') as out:
                    shutil.copyfileobj(archive.extractfile(entry), out)
            else:
                raise ValueError('Release must contain only directories and regular files')


def deploy(sha, stage):
    receive(sys.stdin.buffer, stage)
    if branch_tip() != sha:
        print('A newer push superseded this build.')
        return
    web = stage / 'web'
    stamp = re.search(rb"^const CACHE = 'pip-([0-9a-f]{7,40})'$", (web / 'sw.js').read_bytes(), re.M)
    if not stamp or not sha.startswith(stamp[1].decode()) or not (web / 'game/multiplayer.html').is_file():
        raise ValueError('Missing or incorrect site build')
    if not (stage / 'rooms.js').stat().st_size or not (stage / 'workerd').stat().st_size:
        raise ValueError('Missing room runtime or bundle')

    config = NGINX.read_bytes()
    old = active_release(config)
    # A retry may produce different hashed assets from the same commit. Give it its own release.
    dest = RELEASES / (sha + '-' + stage.name.removeprefix('.stage-'))
    subprocess.run(['cp', '-anl', str(old / '_next/static') + '/.', str(web / '_next/static')], check=True)
    web.rename(dest)
    backup_dir = Path(tempfile.mkdtemp(prefix='.rollback-', dir=ROOMS))
    try:
        for filename in ('workerd', 'index.js'):
            os.link(ROOMS / filename, backup_dir / filename)
        (stage / 'old.conf').write_bytes(config)
        (stage / 'new.conf').write_bytes(ROOT_LINE.sub(lambda m: m[0].replace(m[1], os.fsencode(dest)), config))
        try:
            install(stage / 'workerd', ROOMS / 'workerd')
            install(stage / 'rooms.js', ROOMS / 'index.js')
            subprocess.run(['systemctl', 'restart', 'pip-rooms'], check=True)
            if json.loads(fetch('http://127.0.0.1:8787/health')).get('ok') is not True:
                raise RuntimeError('Local room health check failed')
            install(stage / 'new.conf', NGINX)
            subprocess.run(['systemctl', 'reload', 'pip-web'], check=True)
            if json.loads(fetch('https://rooms.vnyuh.com/health')).get('ok') is not True:
                raise RuntimeError('Public room health check failed')
            for attempt in range(5):
                if stamp[0] in fetch(f'https://poker.vnyuh.com/sw.js?release={dest.name}&probe={attempt}'):
                    break
                time.sleep(1)
            else:
                raise RuntimeError('Public website has the wrong build ID')
        except BaseException:
            install(stage / 'old.conf', NGINX)
            for filename in ('workerd', 'index.js'):
                os.replace(backup_dir / filename, ROOMS / filename)
            subprocess.run(['systemctl', 'restart', 'pip-rooms'], check=True)
            subprocess.run(['systemctl', 'reload', 'pip-web'], check=True)
            raise
    finally:
        if sys.exc_info()[0] is None or not any(backup_dir.iterdir()):
            shutil.rmtree(backup_dir)
    print('Live:', sha)


if __name__ == '__main__':
    if sys.argv[1:] == ['ssh']:
        # sshd forces this entry point for the CI key. Never evaluate client input as shell.
        requested = os.environ.get('SSH_ORIGINAL_COMMAND', '')
        if requested != 'check' and not re.fullmatch(r'deploy [0-9a-f]{40}', requested):
            sys.exit('Only check and deploy <commit SHA> are allowed.')
        os.execv('/usr/bin/sudo', ['sudo', '-n', '--', '/usr/local/sbin/pip-deploy', *requested.split()])
    if sys.argv[1:] == ['check']:
        root = active_release(NGINX.read_bytes())
        if not (root / 'game/multiplayer.html').is_file() or not os.access(ROOMS / 'workerd', os.X_OK):
            sys.exit('Live deployment paths unavailable.')
        subprocess.run(['systemctl', 'is-active', 'pip-web', 'pip-rooms'], check=True)
        print('Deploy receiver ready. Branch tip:', branch_tip())
        sys.exit(0)
    if len(sys.argv) != 3 or sys.argv[1] != 'deploy' or not re.fullmatch('[0-9a-f]{40}', sys.argv[2]):
        sys.exit('Expected check or deploy followed by a full commit SHA.')
    os.umask(0o022)
    with open('/run/pip-deploy.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        with tempfile.TemporaryDirectory(prefix='.stage-', dir=RELEASES) as tmp:
            deploy(sys.argv[2], Path(tmp))
