# Arquitectura — SmartPanel (MVP)

## Decisión confirmada (2026-12-07)
- SmartPanel **convive con Nexo** en la misma NanoPi NEO3. No se modifica ni detiene Nexo.
- Fuente de verdad del código: `C:\Users\Joel Calderon\Documents\SmartPanel\` (PC). Despliegue controlado a la Neo3.
- Arquitectura MVP aceptada: **Home Assistant Container + Mosquitto existente + backend/proxy ligero + frontend ES5/XHR polling**.

## Componentes

### NanoPi NEO3 (servidor, 10.1.12.49)
- **Home Assistant Container** (`ghcr.io/home-assistant/home-assistant:stable`, Docker Engine). Puerto `8123` (LAN). Config persistente en `/opt/smartpanel/homeassistant/configuration`.
- **Mosquitto (existente, host)**: servicio ya activo en `127.0.0.1:1883`. Se reutiliza; SmartPanel/Nexo comparten broker local. Cualquier cambio de auth/ACL se planifica y valida antes.
- **SmartPanel Backend/Proxy (ligero)**: sirve la web estática y expone API local simplificada para el iPad (proxy a HA/MQTT). Evita CORS/tokens en navegador antiguo. Puerto propuesto `8080`.
- **SmartPanel Web**: HTML/CSS/JS ES5, 1024×768, sin dependencias modernas.

### iPad mini 1 (A1432, iOS 9.3.5)
- Safari abre `http://10.1.12.49:8080/` (dashboard). Polling XHR cada N segundos.
- Modo panel: “Añadir a pantalla de inicio” + Acceso guiado (a validar en dispositivo).

### Dispositivos IoT
- ESP32/sensores/actuadores por MQTT (tópicos `smartpanel/...`), integrados como entidades en HA.

## Mapa de puertos / convivencia (no chocar)

| Puerto | Servicio | Dueño | Estado |
|---|---:|---|---|
| 22 | SSH | sistema | activo |
| 1883 (localhost) | Mosquitto | existente (compartido) | activo |
| 3389 | xrdp | sistema | activo |
| 5020 | Modbus TCP | Nexo | activo (NO TOCAR) |
| 8000 | Nexo twin HTTP | Nexo | activo (NO TOCAR) |
| 8080 | SmartPanel web/API | SmartPanel | **propuesto** |
| 8123 | Home Assistant | SmartPanel | **propuesto** (al instalar) |
| 9101 | Nexo | Nexo | activo (NO TOCAR) |

Regla: SmartPanel no usará 8000/5020/9101/3389/1883-público.

## Rutas propuestas en NanoPi (cuando se despliegue)
- `/opt/smartpanel/` — app (web/backend/compose/env).
- `/opt/smartpanel/homeassistant/configuration/` — config HA.
- `/opt/smartpanel/backups/` — respaldos.

No usar `/opt/nexo*` ni `/etc/nexo`.

## Flujo de datos (MVP)
1. iPad carga `index.html` desde SmartPanel backend (8080).
2. JS (ES5) hace polling XHR a `/api/...` del backend.
3. Backend consulta/manda comandos a Home Assistant (HTTP API local, token en servidor).
4. HA integra MQTT/entidades; Mosquitto (localhost) transporta mensajes IoT.

## Compatibilidad iOS 9 (restricciones de diseño)
- ES5 only. Sin fetch/Promise/arrow/let-const/template literals/modules.
- XHR para requests; JSON parse/stringify (soportado) con cuidado.
- CSS simple + flexbox `-webkit-`; sin grid/variables CSS; imágenes optimizadas.
- Evitar WebSocket en MVP. Evitar fuentes/efectos pesados.
- HTTP en LAN (evitar problemas TLS legacy).

## Seguridad (mínimo)
- HA y backend solo en LAN; no exponer a Internet.
- Mosquitto: mantener localhost; si se expone, requerir auth/TLS y ACL (plan separado).
- Credenciales en `.env` / secrets de HA, nunca en git.
- No usar usuario/clave por defecto en servicios nuevos.

## Riesgos a gestionar antes de Fase 2
- Crear swap (no hay) antes de Docker/HA.
- Limitar recorder/logs de HA por espacio en SD.
- Confirmar que Docker Engine (`docker.io`) funciona en este kernel/overlay.
- Verificar config efectiva de Mosquitto (Nexo depende de él). No reiniciar/cambiar sin validar.
