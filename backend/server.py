#!/usr/bin/env python3
# SmartPanel backend/proxy (MVP)
# - Serves static web (iOS 9 compatible frontend)
# - Proxies selected Home Assistant API calls (token stays server-side)
# - Rate limiting, structured logging, config-driven
# Target: NanoPi NEO3 (Debian 13), Python 3.13 stdlib only.

import json
import os
import sys
import time
import logging
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from collections import defaultdict
from threading import Lock

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WEB_DIR = os.path.abspath(os.path.join(BASE_DIR, '..', 'web'))
ENV_PATH = os.path.abspath(os.path.join(BASE_DIR, '..', '.env'))


def load_env(path):
    env = {}
    if not os.path.exists(path):
        return env
    with open(path, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            k, v = line.split('=', 1)
            env[k.strip()] = v.strip()
    return env


ENV = load_env(ENV_PATH)
HOST = ENV.get('SMARTPANEL_BIND', '0.0.0.0')
PORT = int(ENV.get('SMARTPANEL_HTTP_PORT', '8080'))
HA_BASE_URL = ENV.get('HA_BASE_URL', 'http://127.0.0.1:8123').rstrip('/')
HA_TOKEN = ENV.get('HA_TOKEN', '')

# Weather config from env
WEATHER_LAT = ENV.get('WEATHER_LATITUDE', '28.6353')
WEATHER_LON = ENV.get('WEATHER_LONGITUDE', '-106.0889')
WEATHER_TZ = ENV.get('WEATHER_TIMEZONE', 'America/Chihuahua')
WEATHER_CITY = ENV.get('WEATHER_CITY', 'Chihuahua')

# Rate limiting: configurable via env
RATE_LIMIT_MAX = int(ENV.get('RATE_LIMIT_MAX', '300'))
RATE_LIMIT_WINDOW = int(ENV.get('RATE_LIMIT_WINDOW', '60'))
_rate_limit_bucket = defaultdict(list)
_rate_limit_lock = Lock()

WEATHER_CACHE = {'ts': 0, 'data': None}
WEATHER_TTL = 300  # seconds

MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.ico': 'image/x-icon',
}


def json_bytes(obj):
    return json.dumps(obj, separators=(',', ':')).encode('utf-8')


def _log_json(level, msg, **kwargs):
    """Structured JSON logging to stdout."""
    record = {
        'ts': time.time(),
        'level': level,
        'msg': msg,
    }
    record.update(kwargs)
    sys.stdout.write(json.dumps(record, separators=(',', ':')) + '\n')
    sys.stdout.flush()


def _check_rate_limit(ip):
    """Return True if request allowed, False if rate limited."""
    now = time.time()
    with _rate_limit_lock:
        bucket = _rate_limit_bucket[ip]
        # Remove old entries
        while bucket and bucket[0] < now - RATE_LIMIT_WINDOW:
            bucket.pop(0)
        if len(bucket) >= RATE_LIMIT_MAX:
            return False
        bucket.append(now)
        return True


def fetch_weather():
    now = time.time()
    if WEATHER_CACHE['data'] is not None and (now - WEATHER_CACHE['ts']) < WEATHER_TTL:
        return WEATHER_CACHE['data']
    url = (
        'https://api.open-meteo.com/v1/forecast?'
        'latitude={lat}&longitude={lon}&'
        'current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&'
        'timezone={tz}'
    ).format(lat=WEATHER_LAT, lon=WEATHER_LON, tz=WEATHER_TZ.replace('/', '%2F'))
    req = Request(url, headers={'User-Agent': 'SmartPanel/0.1'})
    try:
        resp = urlopen(req, timeout=10)
        raw = resp.read()
        data = json.loads(raw.decode('utf-8', errors='replace'))
        current = data.get('current', {})
        out = {
            'ok': True,
            'city': WEATHER_CITY,
            'temperature': current.get('temperature_2m'),
            'humidity': current.get('relative_humidity_2m'),
            'apparent': current.get('apparent_temperature'),
            'weather_code': current.get('weather_code'),
            'wind': current.get('wind_speed_10m'),
            'time': current.get('time'),
            'source': 'open-meteo'
        }
        WEATHER_CACHE['ts'] = now
        WEATHER_CACHE['data'] = out
        return out
    except Exception as e:
        _log_json('warning', 'weather_fetch_failed', error=str(e))
        if WEATHER_CACHE['data'] is not None:
            return WEATHER_CACHE['data']
        return {'ok': False, 'city': WEATHER_CITY, 'error': str(e)}


class Handler(BaseHTTPRequestHandler):
    server_version = 'SmartPanel/0.1'

    def _client_ip(self):
        # Check X-Forwarded-For first (if behind proxy), else direct client
        xff = self.headers.get('X-Forwarded-For')
        if xff:
            return xff.split(',')[0].strip()
        return self.client_address[0]

    def log_message(self, fmt, *args):
        # Structured access log
        _log_json('info', 'http_request',
                  method=self.command,
                  path=self.path,
                  client=self._client_ip(),
                  user_agent=self.headers.get('User-Agent', '')[:200])

    def _send(self, status, body, content_type='application/json; charset=utf-8'):
        if not isinstance(body, (bytes, bytearray)):
            body = str(body).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def _send_json(self, status, obj):
        self._send(status, json_bytes(obj), 'application/json; charset=utf-8')

    def _read_body(self):
        length = int(self.headers.get('Content-Length', '0') or '0')
        if length <= 0:
            return b''
        return self.rfile.read(length)

    def _validate_origin(self):
        """Validate Origin/Referer for mutating requests. Return True if OK."""
        origin = self.headers.get('Origin')
        referer = self.headers.get('Referer')
        custom = self.headers.get('X-SmartPanel')

        # Allow if custom header present (our frontend sends it)
        if custom == '1':
            return True

        # Allow if Origin/Referer matches our host
        allowed_hosts = [self.headers.get('Host'), 'localhost', '127.0.0.1']
        for h in (origin, referer):
            if h:
                for allowed in allowed_hosts:
                    if allowed and h.startswith('http://' + allowed) or h.startswith('https://' + allowed):
                        return True
        return False

    def _ha_request(self, method, path, body=None):
        """Return (status, data_dict, content_type)."""
        if not HA_TOKEN or HA_TOKEN == 'CHANGE_ME_LONG_LIVED_TOKEN':
            return 503, {'error': 'HA_TOKEN not configured on server'}, 'application/json'
        url = HA_BASE_URL + path
        data = body if body else None
        req = Request(url, data=data)
        req.get_method = lambda: method
        req.add_header('Authorization', 'Bearer ' + HA_TOKEN)
        req.add_header('Content-Type', 'application/json')
        try:
            resp = urlopen(req, timeout=10)
            raw = resp.read()
            ctype = resp.headers.get('Content-Type', 'application/json')
            try:
                parsed = json.loads(raw.decode('utf-8', errors='replace'))
                return resp.getcode(), parsed, ctype
            except Exception:
                return resp.getcode(), {'raw': raw.decode('utf-8', errors='replace')}, ctype
        except HTTPError as e:
            raw = e.read()
            try:
                parsed = json.loads(raw.decode('utf-8', errors='replace'))
                return e.code, parsed, 'application/json'
            except Exception:
                return e.code, {'error': 'ha_http_error', 'status': e.code}, 'application/json'
        except URLError as e:
            return 502, {'error': 'ha_unreachable', 'detail': str(e.reason)}, 'application/json'
        except Exception as e:
            return 500, {'error': 'proxy_error', 'detail': str(e)}, 'application/json'

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        # Rate limiting only for API endpoints (not static files)
        if path.startswith('/api/'):
            if not _check_rate_limit(self._client_ip()):
                _log_json('warning', 'rate_limited', client=self._client_ip())
                return self._send_json(429, {'error': 'rate_limited', 'retry_after': RATE_LIMIT_WINDOW})

        if path == '/api/health':
            return self._send_json(200, {
                'ok': True,
                'service': 'smartpanel',
                'ha_configured': bool(HA_TOKEN and HA_TOKEN != 'CHANGE_ME_LONG_LIVED_TOKEN')
            })

        if path == '/api/weather':
            return self._send_json(200, fetch_weather())

        if path == '/api/config':
            # Serve frontend config (rooms, quick access, scenes)
            config_path = os.path.join(WEB_DIR, 'config.json')
            if os.path.exists(config_path):
                with open(config_path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                return self._send_json(200, data)
            return self._send_json(404, {'error': 'config_not_found'})

        if path == '/api/ha/states':
            status, payload, ctype = self._ha_request('GET', '/api/states')
            if isinstance(payload, (dict, list)):
                return self._send(status, json_bytes(payload), 'application/json; charset=utf-8')
            return self._send(status, payload, ctype)

        if path.startswith('/api/ha/state/'):
            entity_id = path[len('/api/ha/state/'):]
            status, payload, ctype = self._ha_request('GET', '/api/states/' + entity_id)
            if isinstance(payload, (dict, list)):
                return self._send(status, json_bytes(payload), 'application/json; charset=utf-8')
            return self._send(status, payload, ctype)

        # Static files
        self._serve_static(path)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        body = self._read_body()

        # Rate limiting only for API endpoints
        if path.startswith('/api/'):
            if not _check_rate_limit(self._client_ip()):
                _log_json('warning', 'rate_limited_post', client=self._client_ip())
                return self._send_json(429, {'error': 'rate_limited', 'retry_after': RATE_LIMIT_WINDOW})

            # Origin validation for mutating endpoints
            if not self._validate_origin():
                _log_json('warning', 'origin_validation_failed', client=self._client_ip(),
                          origin=self.headers.get('Origin'), referer=self.headers.get('Referer'))
                return self._send_json(403, {'error': 'forbidden', 'reason': 'invalid_origin'})

        # /api/ha/services/<domain>/<service>
        if path.startswith('/api/ha/services/'):
            parts = path.strip('/').split('/')
            # ['api','ha','services','domain','service']
            if len(parts) == 5:
                domain = parts[3]
                service = parts[4]
                status, payload, ctype = self._ha_request('POST', '/api/services/%s/%s' % (domain, service), body if body else b'{}')
                if isinstance(payload, (dict, list)):
                    return self._send(status, json_bytes(payload), 'application/json; charset=utf-8')
                return self._send(status, payload, ctype)
            return self._send_json(400, {'error': 'invalid_service_path'})

        return self._send_json(404, {'error': 'not_found'})

    def _serve_static(self, path):
        if path == '/':
            path = '/index.html'
        # prevent path traversal
        safe = os.path.normpath(path.lstrip('/'))
        full = os.path.abspath(os.path.join(WEB_DIR, safe))
        if not full.startswith(WEB_DIR):
            return self._send_json(403, {'error': 'forbidden'})
        if os.path.isdir(full):
            full = os.path.join(full, 'index.html')
        if not os.path.exists(full):
            return self._send_json(404, {'error': 'not_found', 'path': path})
        ext = os.path.splitext(full)[1].lower()
        ctype = MIME.get(ext, 'application/octet-stream')
        with open(full, 'rb') as f:
            data = f.read()
        self._send(200, data, ctype)


def main():
    server = HTTPServer((HOST, PORT), Handler)
    _log_json('info', 'server_start', host=HOST, port=PORT, web_dir=WEB_DIR, ha_url=HA_BASE_URL)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        _log_json('info', 'server_stop', reason='keyboard_interrupt')
    finally:
        server.server_close()


if __name__ == '__main__':
    main()