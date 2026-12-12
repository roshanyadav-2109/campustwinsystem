#!/usr/bin/env python3
"""Writes /srv/eternity/demo/.env (mode 600) for the DEMO environment from /srv/eternity/secrets/demo/ (mode 700), making every
demo key once on first run. Run on Hostinger as root. Never prints a value.

Nothing here is live's: the demo has its own JWT secret, its own ES256 signing key and its own anon / service keys, so a live
token or key is worthless against the demo and a demo one is worthless against live.

    demo-env.py            make what is missing, then write .env
    demo-env.py --show-public   print the two values the sandbox apps are BUILT with (address and anon key: public by design)
"""
import base64
import hashlib
import hmac
import json
import os
import secrets
import subprocess
import sys
import time
import uuid

HERE = '/srv/eternity/demo'
S = '/srv/eternity/secrets/demo'
HOST = 'db-sbx.campustwin.org'


def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode()


def keep(name, make):
    """A value made once and kept in secrets/demo/<name>."""
    path = f'{S}/{name}'
    if os.path.exists(path):
        return open(path).read().strip()
    value = make()
    old = os.umask(0o077)
    with open(path, 'w') as f:
        f.write(value + '\n')
    os.umask(old)
    return value


def es256():
    pem = subprocess.run(['openssl', 'ecparam', '-name', 'prime256v1', '-genkey', '-noout'], capture_output=True, check=True).stdout
    der = subprocess.run(['openssl', 'ec', '-outform', 'DER'], input=pem, capture_output=True, check=True).stdout
    i = der.index(b'\x04\x20') + 2
    d = der[i:i + 32]
    j = der.rindex(b'\x03\x42\x00\x04') + 4
    x, y = der[j:j + 32], der[j + 32:j + 64]
    return json.dumps({'kty': 'EC', 'crv': 'P-256', 'alg': 'ES256', 'use': 'sig', 'kid': str(uuid.uuid4()),
                       'key_ops': ['sign', 'verify'], 'd': b64u(d), 'x': b64u(x), 'y': b64u(y)})


def hs256_jwt(secret, role):
    h = b64u(json.dumps({'alg': 'HS256', 'typ': 'JWT'}, separators=(',', ':')).encode())
    now = int(time.time())
    p = b64u(json.dumps({'iss': 'supabase', 'ref': 'db-sbx', 'role': role, 'iat': now, 'exp': now + 10 * 365 * 86400},
                        separators=(',', ':')).encode())
    s = b64u(hmac.new(secret.encode(), f'{h}.{p}'.encode(), hashlib.sha256).digest())
    return f'{h}.{p}.{s}'


os.makedirs(S, mode=0o700, exist_ok=True)
os.chmod(S, 0o700)
jwt_secret = keep('jwt-secret', lambda: secrets.token_hex(32))
signing = json.loads(keep('signing-key.json', es256))
anon = keep('anon-key', lambda: hs256_jwt(jwt_secret, 'anon'))
service = keep('service-role-key', lambda: hs256_jwt(jwt_secret, 'service_role'))
pg_password = keep('postgres-password', lambda: secrets.token_hex(24))
secret_key_base = keep('secret-key-base', lambda: secrets.token_urlsafe(48))
realtime_enc = keep('realtime-enc-key', lambda: secrets.token_hex(8))

if '--show-public' in sys.argv:
    # Public by design (every visitor's browser gets them), printed only on request for the build settings.
    print(f'NEXT_PUBLIC_SUPABASE_URL=https://{HOST}')
    print(f'NEXT_PUBLIC_SUPABASE_ANON_KEY={anon}')
    sys.exit(0)

public = {k: v for k, v in signing.items() if k not in ('d', 'key_ops')} | {'key_ops': ['verify']}
hs = {'kty': 'oct', 'alg': 'HS256', 'k': b64u(jwt_secret.encode()), 'key_ops': ['verify']}
env = {
    'POSTGRES_PASSWORD': pg_password,
    'SECRET_KEY_BASE': secret_key_base,
    'REALTIME_DB_ENC_KEY': realtime_enc,
    'JWT_SECRET': jwt_secret,
    'JWT_EXPIRY': '3600',
    'JWT_ISSUER': f'https://{HOST}/auth/v1',
    'JWT_KEYS': json.dumps([signing, hs], separators=(',', ':')),
    'JWKS_VERIFY': json.dumps({'keys': [public, hs]}, separators=(',', ':')),
    'ANON_KEY': anon,
    'SERVICE_ROLE_KEY': service,
    'API_EXTERNAL_URL': f'https://{HOST}',
    'SITE_URL': 'https://console-sbx.campustwin.org',
    'ADDITIONAL_REDIRECT_URLS': 'https://*-sbx.campustwin.org/**',
}
lines = []
for name, value in env.items():
    if "'" in value or '\n' in value:
        raise SystemExit(f'{name}: has a quote or a line break')
    lines.append(f"{name}='{value}'")
umask = os.umask(0o077)
with open(f'{HERE}/.env.part', 'w') as f:
    f.write('\n'.join(lines) + '\n')
os.umask(umask)
os.replace(f'{HERE}/.env.part', f'{HERE}/.env')
os.chmod(f'{HERE}/.env', 0o600)
print(f'demo .env: {len(env)} settings; signing key {signing["kid"][:8]} (demo only)')
