# Testes de Carga com k6

> Desde 23/12/2026 a carga das metas do ADR-008 roda em `tests/scripts/carga.js`, só com o Node. O k6 fica como opção para cenários maiores.

k6 será usado futuramente para carga e performance de API.

Ele não será instalado nesta sprint, e não será criado teste de carga real enquanto não houver massa estável e critérios mínimos de ambiente.

## Cenários futuros

- carga em `/auth/login`
- carga em `/auth/me`
- carga em `/alunos`
- carga em `/pagamentos`
- carga em `/audit-logs` com perfil autorizado

## Comando futuro

```bash
k6 run tests/k6/auth-load.js
```

Status: pendente.
