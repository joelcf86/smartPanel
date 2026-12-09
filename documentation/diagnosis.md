# Diagnóstico — Fase 1 (NanoPi NEO3)

Fecha: 2026-12-07  
Método: inspección SSH de solo lectura sobre `pi@10.1.12.49`. Sin cambios aplicados.

## Sistema
- Hostname: `NanoPi-NEO3`
- OS: Debian GNU/Linux 13 (trixie), `VERSION_ID=13`
- Kernel: `Linux 6.6.134+ #3 SMP Thu May 14 18:34:59 CST 2026 aarch64`
- Arquitectura: `arm64`

## Recursos
- RAM: 1.9 GiB total, ~235 MiB usados, ~1.7 GiB disponibles.
- Swap: **0 B** (sin swap).
- CPU: 4 núcleos (Cortex-A53 / RK3328).
- Disco: microSD 14.8 GB; raíz overlay 13G, **3.3G usado, 9.0G libre (27%)**.
  - Montaje raíz: `overlay rw lowerdir=/root,upperdir=/data/root,workdir=/data/work`

## Red
- `eth0` UP: `10.1.12.49/24`, gateway `10.1.12.1`.
- DNS funcional (resuelve github.com).

## Software relevante
- Docker: **NO instalado**. Candidato apt disponible: `docker.io 26.1.5+dfsg1-9+deb13u1` (arm64).
- Docker Compose plugin: **NO instalado**.
- Mosquitto: **instalado y activo** (`2.0.21-1`) + `mosquitto-clients`.
  - Escucha: `127.0.0.1:1883` y `[::1]:1883` (solo localhost).
  - Config: `/etc/mosquitto/mosquitto.conf` por defecto + `include_dir /etc/mosquitto/conf.d` (solo README en conf.d).
- Python: 3.13.5 (pip 25.1.1). Node: v20.19.2. Git: 2.47.3.

## Servicios en ejecución (resumen)
- Sistema: ssh, NetworkManager, systemd-timesyncd, cron, journald, dbus.
- Escritorio/remoto: lightdm, xrdp/xrdp-sesman (puerto 3389).
- Proyecto Nexo (activo): `nexo-gateway.service`, `nexo-cell.service`, `nexo-twin.service`.

## Puertos observados
- `22` SSH
- `1883` Mosquitto (solo localhost)
- `3389` xrdp
- `5020` nexo-cell (Modbus TCP, 0.0.0.0)
- `8000` nexo-twin (HTTP, 0.0.0.0, responde 200)
- `9101` (servicio Nexo, 0.0.0.0)

## Trabajo existente (conservar)
- `/opt/nexo`, `/opt/nexo-cell`, `/etc/nexo`, `/var/lib/nexo` + unidades systemd `nexo-*`.
- En PC local: `C:\Users\Joel Calderon\nanopi-neo3\` (proyecto Nexo, distinto).
- **No hay SmartPanel ni Home Assistant en la Neo3.**

## Riesgos / restricciones
- Sin swap y RAM limitada: instalar HA requiere controlar memoria.
- SD de 16 GB (9 GB libres): vigilar DB/logs de HA.
- Convivencia obligatoria con Nexo: no reutilizar puertos 8000/5020/9101 ni alterar sus servicios.
- Mosquitto ya usado por Nexo (localhost): cualquier cambio de config debe validarse contra Nexo.
- iOS 9.3.5: obliga frontend legacy (ES5/XHR) y backend/proxy recomendado.
- UFW no activo; hay servicios expuestos (xrdp, nexo-twin/cell). No exponer HA/MQTT a Internet.
