# SmartPanel

Panel domótico local para casa, diseñado para correr en **NanoPi NEO3** y usarse desde un **iPad mini 1 (iOS 9.3.5, Safari)** como interfaz táctil tipo control de pared.

![SmartPanel Preview](docs/images/panel-preview.png)

## Estado actual

Proyecto en desarrollo (MVP funcional).

Ya implementado:
- Dashboard web oscuro estilo "Dark Tech" optimizado para **1024x768** (iPad mini 1).
- Backend local en Python (stdlib) que sirve la web y actúa como proxy/API.
- Integración con **Home Assistant** (lectura de estados y control de entidades).
- Integración de clima real de **Chihuahua, MX** (Open-Meteo).
- Control por habitación (switch + slider) conectado a entidades reales de Home Assistant.
- Despliegue en NanoPi con servicio `systemd`.
- Compatibilidad enfocada en Safari iOS 9 (HTML/CSS/JS ES5, sin frameworks modernos).

## Objetivo

Tener un panel local, rápido y estable para controlar la casa (luces, clima, escenas, seguridad, energía, cámaras, etc.) sin depender de servicios en la nube para la operación diaria.

## Arquitectura (MVP)

- **NanoPi NEO3 (Debian 13, ARM64)**: servidor principal
  - **SmartPanel Web + Backend** (`:8080`) – Python stdlib
  - **Home Assistant Container** (`:8123`) – automatización/entidades
  - **Mosquitto MQTT** (`127.0.0.1:1883`) – mensajería IoT
- **iPad mini 1 (iOS 9.3.5)**: cliente web (Safari / modo kiosko)
- **ESP32 / sensores / relés**: dispositivos IoT (vía MQTT / HA)

> Nota: SmartPanel convive con el proyecto Nexo en la misma NanoPi (servicios y puertos separados).

## Estructura del proyecto

```text
SmartPanel/
├── backend/
│   ├── server.py              # Servidor web + API/proxy HA + clima
│   └── smartpanel.service     # Servicio systemd
├── web/
│   ├── index.html             # UI principal
│   └── assets/
│       ├── css/app.css        # Estilos Dark Tech / responsive iPad
│       ├── js/app.js          # Lógica ES5 (XHR, render, control HA)
│       └── images/            # Imágenes de clima y habitaciones
├── docs/
│   ├── adr/
│   ├── runbooks/
│   └── images/
├── documentation/             # Diagnóstico, arquitectura, changelog
├── docker-compose.yml         # Home Assistant (contenedor)
├── .env.example               # Plantilla de variables
└── README.md
```

## Requisitos

### Hardware objetivo
- NanoPi NEO3 (o similar ARM64 Linux)
- iPad mini 1 (A1432, iOS 9.3.5) como panel
- (Opcional) ESP32, sensores, relés, cámaras IP

### Software (NanoPi)
- Debian/Ubuntu Linux
- Docker + Docker Compose (para Home Assistant)
- Mosquitto (MQTT)
- Python 3

## Configuración

1. Copia el archivo de ejemplo y ajusta valores:

```bash
cp .env.example .env
```

2. Variables importantes (ejemplo):

```env
# SmartPanel Backend
SMARTPANEL_BIND=0.0.0.0
SMARTPANEL_HTTP_PORT=8080

# Home Assistant
HA_BASE_URL=http://127.0.0.1:8123
HA_TOKEN=TU_TOKEN_LARGO_DE_HOME_ASSISTANT

# Clima (Open-Meteo, sin API key)
WEATHER_LATITUDE=28.6353
WEATHER_LONGITUDE=-106.0889
WEATHER_TIMEZONE=America/Chihuahua
WEATHER_CITY=Chihuahua
```

3. En Home Assistant crea un **Long-Lived Access Token** (Perfil > Tokens de acceso de larga duración) y colócalo en `.env`.

> **Seguridad:** no subas `.env` al repositorio. El token de Home Assistant debe mantenerse privado. El archivo `.env` está en `.gitignore`.

## Ejecución (desarrollo/prueba)

```bash
python3 backend/server.py
```

Abrir en navegador:
- `http://IP_DE_TU_NANOPI:8080`

## Despliegue en NanoPi (resumen)

- Backend/UI en `/opt/smartpanel`
- Servicio systemd: `smartpanel.service`
- Home Assistant en contenedor Docker (puerto `8123`)

Comandos útiles:

```bash
sudo systemctl status smartpanel.service
sudo systemctl restart smartpanel.service
sudo journalctl -u smartpanel.service -f
```

## API local (backend)

- `GET /api/health` – estado del backend
- `GET /api/config` – configuración del frontend (habitaciones, accesos rápidos, escenas)
- `GET /api/ha/states` – estados de entidades (proxy a HA)
- `GET /api/ha/state/<entity_id>` – estado de una entidad
- `POST /api/ha/services/<domain>/<service>` – ejecutar servicio en HA (requiere header `X-SmartPanel: 1` o Origin válido)
- `GET /api/weather` – clima actual (configurable via `.env`)

## Compatibilidad iOS 9 (importante)

El frontend está hecho a propósito con compatibilidad legacy:
- JavaScript **ES5** (sin `let/const`, sin arrow functions, sin `fetch` obligatorio)
- XHR para requests
- CSS compatible (sin dependencias modernas críticas)
- Sin bundlers/frameworks frontend

Esto es clave para que funcione bien en Safari de iPad mini 1.

## Roadmap corto

- [ ] Mapear entidades reales por habitación (Cocina/Recámara/Exterior)
- [ ] Secciones reales: Iluminación, Clima, Seguridad, Energía, Cámaras
- [ ] Configuración visual de mapeo de entidades
- [ ] Modo kiosko iPad (Guided Access / flujo de inicio)
- [ ] Integración MQTT/ESP32 de extremo a extremo
- [ ] Automatizaciones y escenas reales

## Licencia

Este proyecto está bajo licencia [MIT](LICENSE).
