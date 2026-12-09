# Changelog — SmartPanel

## 2026-12-07 — Fase 1: diagnóstico y esqueleto
- Inspección local (Windows): no existía código SmartPanel; existe `nanopi-neo3` (proyecto Nexo, distinto).
- Diagnóstico remoto de solo lectura en NanoPi `10.1.12.49` (Debian 13 arm64, 2GB RAM, sin swap, 9GB libres).
- Confirmado: Docker no instalado; Mosquitto activo (localhost:1883); Nexo en ejecución (8000/5020/9101) — se debe conservar.
- Confirmado: sin SmartPanel/Home Assistant previos en Neo3.
- Creada estructura inicial del repo en `Documents\SmartPanel` (documentación + esqueleto, sin despliegue).
- Decisiones: convivencia con Nexo; fuente de verdad en PC; MVP HA Container + Mosquitto existente + backend/proxy + frontend ES5/XHR.

## 2026-12-08 — Fase 2 (inicio): base de recursos
- Paso 2.1 OK: respaldo de config Mosquitto en `~/smartpanel-backup/mosquitto.2026-12-08/` (Neo3). Nexo/mosquitto verificados activos.
- Paso 2.2 (swapfile en overlay) falló: `swapon` devolvió `Invalid argument` (swapfile no soportado sobre overlay). Rollback limpio aplicado (archivo y fstab eliminados).
- Paso 2.2 alternativo OK: instalado `zram-tools` (Debian trixie), `PERCENT=50`, `PRIORITY=100`, servicio `zramswap` activo. Swap activo: `/dev/zram0` ~975 MiB, 0 usado. Sin cambios a Nexo/Mosquitto.
- Paso 2.3 OK: instalado `docker.io 26.1.5+dfsg1` y `docker-compose 2.26.1` (Debian). Servicio docker activo. `pi` agregado a grupo `docker`. Prueba `hello-world` (arm64v8) exitosa. Nexo/mosquitto siguen activos. Nota: Docker usa storage driver `vfs` (funcional, pero menos eficiente en espacio).
- Paso 2.4 OK: creada estructura `/opt/smartpanel/{homeassistant/configuration,web,backend,backups}` en Neo3. Copiados `docker-compose.yml` y `.env` (plantilla).
- Paso 2.5 BLOQUEADO (primer intento): descarga de `ghcr.io/home-assistant/home-assistant:stable` (arm64) llenó la SD al 94% con driver `vfs` (overlay2 no soportado sobre raíz overlayfs). Descarga detenida y limpieza realizada. Disco recuperado a ~31% (8.6 GB libres). Nexo/mosquitto intactos.
- Decisión: opción 1 (USB para Docker/HA).
- USB detectado y preparado: Verbatim STORE N GO 7.75GB (`/dev/sda1`) reformateado a ext4 (`smartpanel-data`, UUID `1089b99c-56f3-4320-be2a-5518cb596943`), montado en `/srv/smartpanel-data` y agregado a fstab (`nofail`).
- Docker reconfigurado: `data-root=/srv/smartpanel-data/docker` (`/etc/docker/daemon.json`). Storage driver ahora `overlay2` (OK). Disco USB: ~6.7 GB libres.
- Paso 2.5 (reintento) PAUSADO: descarga de HA en curso pero lenta (ARM64/USB). Usuario solicitó cancelar para continuar mañana. Proceso `docker compose up` detenido limpiamente; sin contenedor/imagen HA final. Docker/overlay2/USB quedan configurados y listos para reintentar. Nexo/mosquitto/zramswap intactos.
- Paso 2.5 completado: imagen HA descargada y contenedor `smartpanel-homeassistant` en ejecución (puerto 8123). Onboarding HA completado por el usuario desde la LAN.

## 2026-12-08 — Fase 3 (inicio): backend + web MVP
- Creado `backend/server.py` (Python stdlib): sirve `web/`, proxy `/api/ha/*` a HA con token server-side.
- Desplegado en Neo3 `/opt/smartpanel/` y configurado como servicio systemd `smartpanel.service` (puerto 8080, habilitado).
- Web MVP actualizada (ES5/XHR polling 5s): muestra estado de conexión y conteo de entidades HA.
- Validación: `/api/health` OK, `/api/ha/states` devuelve entidades, `http://10.1.12.49:8080/` responde 200.
- Inicio rediseñado (MVP visual): resumen (clima/sistema/seguridad), tarjetas de ambientes con toggle, escenas rápidas (HA o placeholders), energía y actividad reciente. Render dinámico con datos HA.
- Clima Chihuahua agregado: endpoint `/api/weather` (Open-Meteo, sin API key, cache 5 min) y tarjeta en Inicio mostrando temperatura/condición/sensación/humedad/viento.
- Inicio rediseñado según especificación Dark Tech (1024x768 sin scroll): sidebar Mi Hogar, saludo "¡Hola, Joel!", tarjeta clima Chihuahua + interior, 4 tarjetas de ambientes con toggles, módulos de climatización/energía/seguridad/escenas rápidas y barra de accesos rápidos. Desplegado en NeoPi.
