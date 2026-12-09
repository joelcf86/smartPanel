#!/usr/bin/env python3
# SmartPanel backend/proxy (MVP)
# - Serves static web (iOS 9 compatible frontend)
# - Proxies selected Home Assistant API calls (token stays server-side)
# Target: NanoPi NEO3 (Debian 13), Python 3.13 stdlib only.

import json
import os
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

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
    return json.dumps(obj).encode('utf-8')


def fetch_weather_chihuahua():
    now = time.time()
    if WEATHER_CACHE['data'] is not None and (now - WEATHER_CACHE['ts']) < WEATHER_TTL:
        return WEATHER_CACHE['data']
    url = 'https://api.open-meteo.com/v1/forecast?latitude=28.6353&longitude=-106.0889&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=America%2FChihuahua'
    req = Request(url, headers={'User-Agent': 'SmartPanel/0.1'})
    try:
        resp = urlopen(req, timeout=10)
        raw = resp.read()
        data = json.loads(raw.decode('utf-8', errors='replace'))
        current = data.get('current', {})
        out = {
            'ok': True,
            'city': 'Chihuahua',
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
        if WEATHER_CACHE['data'] is not None:
            return WEATHER_CACHE['data']
        return {'ok': False, 'city': 'Chihuahua', 'error': str(e)}


class Handler(BaseHTTPRequestHandler):
    server_version = 'SmartPanel/0.1'

    def log_message(self, fmt, *args):
        # Avoid logging tokens; keep default minimal format.
        sys.stdout.write('%s - %s\n' % (self.address_string(), fmt % args))
        sys.stdout.flush()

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

    def _ha_request(self, method, path, body=None):
        if not HA_TOKEN or HA_TOKEN == 'CHANGE_ME_LONG_LIVED_TOKEN':
            return 503, {'error': 'HA_TOKEN not configured on server'}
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
            return resp.getcode(), (raw, ctype)
        except HTTPError as e:
            raw = e.read()
            try:
                return e.code, (json.loads(raw.decode('utf-8', errors='replace')), 'application/json')
            except Exception:
                return e.code, ({'error': 'ha_http_error', 'status': e.code}, 'application/json')
        except URLError as e:
            return 502, ({'error': 'ha_unreachable', 'detail': str(e.reason)}, 'application/json')
        except Exception as e:
            return 500, ({'error': 'proxy_error', 'detail': str(e)}, 'application/json')

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path

        if path == '/api/health':
            return self._send_json(200, {'ok': True, 'service': 'smartpanel', 'ha_configured': bool(HA_TOKEN and HA_TOKEN != 'CHANGE_ME_LONG_LIVED_TOKEN')})

        if path == '/api/weather':
            return self._send_json(200, fetch_weather_chihuahua())

        if path == '/api/ha/states':
            status, payload = self._ha_request('GET', '/api/states')
            if isinstance(payload, tuple):
                body, ctype = payload
                if isinstance(body, (dict, list)):
                    return self._send(status, json_bytes(body), 'application/json; charset=utf-8')
                return self._send(status, body, ctype)
            return self._send_json(status, payload)

        if path.startswith('/api/ha/state/'):
            entity_id = path[len('/api/ha/state/'):]
            status, payload = self._ha_request('GET', '/api/states/' + entity_id)
            if isinstance(payload, tuple):
                body, ctype = payload
                if isinstance(body, (dict, list)):
                    return self._send(status, json_bytes(body), 'application/json; charset=utf-8')
                return self._send(status, body, ctype)
            return self._send_json(status, payload)

        # Static files
        self._serve_static(path)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path
        body = self._read_body()

        # /api/ha/services/<domain>/<service>
        if path.startswith('/api/ha/services/'):
            parts = path.strip('/').split('/')
            # ['api','ha','services','domain','service']
            if len(parts) == 5:
                domain = parts[3]
                service = parts[4]
                status, payload = self._ha_request('POST', '/api/services/%s/%s' % (domain, service), body if body else b'{}')
                if isinstance(payload, tuple):
                    body2, ctype = payload
                    if isinstance(body2, (dict, list)):
                        return self._send(status, json_bytes(body2), 'application/json; charset=utf-8')
                    return self._send(status, body2, ctype)
                return self._send_json(status, payload)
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
    print('SmartPanel server listening on http://%s:%s' % (HOST, PORT))
    print('Serving web from: %s' % WEB_DIR)
    print('HA base URL: %s' % HA_BASE_URL)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
