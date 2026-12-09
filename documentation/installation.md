# Instalación (plan) — NO ejecutado todavía

> Este documento es un plan. Cada paso se ejecutará solo tras validación de la fase anterior.
> Dispositivo destino: NanoPi NEO3 (`pi@10.1.12.49`, Debian 13 arm64). No tocar Nexo.

## Pre-requisitos (verificados en Fase 1)
- [x] Debian 13 arm64, kernel 6.6, red OK.
- [x] Python/Node/Git presentes.
- [x] Mosquitto activo (localhost:1883).
- [x] 9 GB libres en SD, 2 GB RAM.
- [ ] Swap configurado (recomendado antes de Docker/HA).
- [ ] Docker Engine + Compose instalados.
- [ ] Directorio `/opt/smartpanel` creado.

## Fase 2 (propuesta, pendiente de ejecutar)
1. **Respaldar estado actual** (listado de servicios/config mosquitto/nexo) — solo lectura/copia.
2. **Crear swap** (archivo pequeño, p. ej. 1-2 GB) y validar.
3. **Instalar Docker Engine** (`docker.io` + compose plugin/compat) desde repos Debian; validar `docker run hello-world` (imagen arm64).
4. **Crear estructura `/opt/smartpanel`** (sin tocar `/opt/nexo*`).
5. **Desplegar Home Assistant Container** (puerto 8123, TZ, volumen persistente, `DISABLE_JEMALLOC` si aplica).
6. **Validar HA** en LAN (`http://10.1.12.49:8123`) desde PC (no iPad aún).
7. **Definir integración MQTT** con broker existente (usuario/ACL/tema SmartPanel) sin romper Nexo.

## Fase 3 (propuesta)
- Servir web estática SmartPanel en puerto 8080.
- Implementar backend/proxy mínimo (API) con token HA en servidor.
- Probar en iPad iOS 9 (XHR/polling, layout 1024x768).

## Comandos
Se documentarán por paso, indicando: **dispositivo**, **directorio**, **comando**, **resultado esperado** y **rollback**.
Ningún comando se ejecuta en esta fase de documentación.
