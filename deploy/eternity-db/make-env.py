#!/usr/bin/env python3
"""Writes /srv/eternity/.env (mode 600) from the settings copied off Eternity's cloud project into /srv/eternity/secrets/
(2026-12-06). Run on Hostinger as root. Never prints a value.

    make-env.py     keeps POSTGRES_PASSWORD, SECRET_KEY_BASE, REALTIME_DB_ENC_KEY, PG_META_CRYPTO_KEY if .env has them (a new
                    database password would lock the running services out of their own database), and our signing key
                    (secrets/own-signing-key.json, made once).

Signing keys. The cloud signs with an ES256 key whose private half Supabase never hands out, so this server signs with its own
ES256 key. Every token is still accepted if it was signed by: our key, the cloud's ES256 key (public half, from the cloud's JWKS)
or the cloud's legacy HS256 secret. So tokens issued before the move work until they expire (an hour), and their refresh tokens,
which are rows in the copied database, get new ones from here: nobody has to sign in again.
"""
import base64
import json
import os
import secrets
import subprocess
import sys
import uuid

HERE = '/srv/eternity'
S = f'{HERE}/secrets'

def load(name):
    with open(f'{S}/{name}') as f:
        return json.load(f)

def b64u(b):
    return base64.urlsafe_b64encode(b).rstrip(b'=').decode()

def own_key():
    """Our ES256 signing key as a private JWK; made once with openssl and kept."""
    path = f'{S}/own-signing-key.json'
    if os.path.exists(path):
        return load('own-signing-key.json')
    pem = subprocess.run(['openssl', 'ecparam', '-name', 'prime256v1', '-genkey', '-noout'], capture_output=True, check=True).stdout
    der = subprocess.run(['openssl', 'ec', '-outform', 'DER'], input=pem, capture_output=True, check=True).stdout
    # SEC1 ECPrivateKey: 30 len 02 01 01 04 20 <d:32> a0 ... a1 ... 03 42 00 04 <x:32> <y:32>
    i = der.index(b'\x04\x20') + 2
    d = der[i:i + 32]
    j = der.rindex(b'\x03\x42\x00\x04') + 4
    x, y = der[j:j + 32], der[j + 32:j + 64]
    jwk = {'kty': 'EC', 'crv': 'P-256', 'alg': 'ES256', 'use': 'sig', 'kid': str(uuid.uuid4()),
           'key_ops': ['sign', 'verify'], 'd': b64u(d), 'x': b64u(x), 'y': b64u(y)}
    old = os.umask(0o077)
    with open(path, 'w') as f:
        json.dump(jwk, f)
    os.umask(old)
    return jwk

keys = load('api-keys.json')                # the project's API keys: long legacy anon/service_role, short publishable/secret
jwt_secret = load('jwt-secret.json')['JWT_SECRET']
cloud_jwks = load('cloud-jwks.json')['keys']   # public halves only
google = load('google-client.json')
auth = load('cloud-auth-config.json')

old = {}
if os.path.exists(f'{HERE}/.env'):
    for line in open(f'{HERE}/.env'):
        name, _, value = line.rstrip('\n').partition('=')
        if value.startswith("'") and value.endswith("'"):
            value = value[1:-1]
        old[name] = value

mine = own_key()
mine_public = {k: v for k, v in mine.items() if k not in ('d', 'key_ops')} | {'key_ops': ['verify']}
hs256 = {'kty': 'oct', 'alg': 'HS256', 'k': b64u(jwt_secret.encode()), 'key_ops': ['verify']}
cloud_public = [k | {'key_ops': ['verify']} for k in cloud_jwks]

env = {
    'POSTGRES_PASSWORD': old.get('POSTGRES_PASSWORD') or secrets.token_hex(24),
    'SECRET_KEY_BASE': old.get('SECRET_KEY_BASE') or secrets.token_urlsafe(48),
    'REALTIME_DB_ENC_KEY': old.get('REALTIME_DB_ENC_KEY') or secrets.token_hex(8),
    'PG_META_CRYPTO_KEY': old.get('PG_META_CRYPTO_KEY') or secrets.token_urlsafe(32),
    'JWT_SECRET': jwt_secret,
    'JWT_EXPIRY': str(auth.get('jwt_exp') or 3600),
    'JWT_ISSUER': 'https://uiakimzaixtfcklqlwqz.supabase.co/auth/v1',
    # GoTrue: our private key signs; the others verify.
    'JWT_KEYS': json.dumps([mine] + cloud_public + [hs256], separators=(',', ':')),
    # PostgREST and Realtime: every key a valid token may carry.
    'JWKS_VERIFY': json.dumps({'keys': [mine_public] + cloud_public + [hs256]}, separators=(',', ':')),
    # What functions are told (public keys only).
    'JWKS_PUBLIC': json.dumps({'keys': [mine_public] + cloud_jwks}, separators=(',', ':')),
    'ANON_KEY': keys['anon'],
    'SERVICE_ROLE_KEY': keys['service_role'],
    'SUPABASE_PUBLISHABLE_KEY': keys['publishable:default'],
    'SUPABASE_SECRET_KEY': keys['secret:default'],
    'API_EXTERNAL_URL': old.get('API_EXTERNAL_URL') or 'https://api.campustwin.org',
    'SITE_URL': auth['site_url'],
    'ADDITIONAL_REDIRECT_URLS': auth['uri_allow_list'],
    'GOOGLE_CLIENT_ID': google['client_id'],
    'GOOGLE_SECRET': google['secret'],
    'AZURE_CLIENT_ID': auth['external_azure_client_id'],
    # The apps sign in with Microsoft's ID token, which needs only the client ID. The cloud's secret is not readable (stored
    # hashed); this placeholder is only used by the code flow, which nothing here calls.
    'AZURE_SECRET': old.get('AZURE_SECRET') or 'id-token-flow-only',
}
if 'COMPOSE_FILE' in old:
    env['COMPOSE_FILE'] = old['COMPOSE_FILE']

lines = []
for name, value in env.items():
    if "'" in value or '\n' in value:
        raise SystemExit(f'{name}: has a quote or a line break; cannot be written as one quoted line')
    lines.append(f"{name}='{value}'")
umask = os.umask(0o077)
with open(f'{HERE}/.env.part', 'w') as f:
    f.write('\n'.join(lines) + '\n')
os.umask(umask)
os.chmod(f'{HERE}/.env.part', 0o600)
os.replace(f'{HERE}/.env.part', f'{HERE}/.env')
print(f'.env: {len(env)} settings; signing key {mine["kid"][:8]}; verifying keys: ours, {len(cloud_public)} of the cloud ES256, HS256')
