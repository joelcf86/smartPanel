# SmartPanel Backend (plan)

Rol previsto (MVP): servidor ligero local en NanoPi (puerto 8080) que
1. Sirve la web estática (`web/`) compatible con iOS 9.
2. Expone una API simple para el iPad (JSON, HTTP).
3. Actúa como proxy hacia Home Assistant (token en servidor, no en navegador).
4. (Opcional) publica/suscribe MQTT para diagnósticos.

Restricciones:
- Compatible con clientes antiguos (HTTP simple, sin requerir CORS complejo en iPad).
- Sin dependencias pesadas; preferir Python stdlib o Node mínimo ya presentes en Neo3.
- No exponer secretos al frontend.
- No usar puertos de Nexo (8000/5020/9101).

Estado: no implementado (pendiente de Fase 2/3).
