# 🛠️ Exemplos de Uso — Agent-Brain

Este guia demonstra **8 fluxos reais do dia a dia** com o **Agent-Brain v2**, mostrando em cada cenário: o **prompt do usuário**, a **chamada MCP JSON** enviada pelo agente e a **resposta esperada** do servidor.

---

## Sumário

1. [Criar um novo projeto no cérebro (`meu-saas`)](#1-criar-um-novo-projeto-no-cérebro-meu-saas)
2. [Retomar sessão em ~2k tokens (Camada 0 + Camada 1 `bootstrap_project`)](#2-retomar-sessão-em-2k-tokens-camada-0--camada-1-bootstrap_project)
3. [Explorar um documento gigante sem estourar contexto (`outline` → `section`)](#3-explorar-um-documento-gigante-sem-estourar-contexto-outline--section)
4. [Busca BM25 ranqueada, filtro por `tag` e regex multilinha (`^## `)](#4-busca-bm25-ranqueada-filtro-por-tag-e-regex-multilinha--)
5. [Navegar pelo grafo Obsidian com `[[wikilinks]]` e `with_links=true`](#5-navegar-pelo-grafo-obsidian-com-wikilinks-e-with_linkstrue)
6. [Salvar e compactar com segurança (`expected_hash` + `mode="patch"` + `touch_updated`)](#6-salvar-e-compactar-com-segurança-expected_hash--modepatch--touch_updated)
7. [Auditar a saúde do vault (`brain_index(mode="lint")`)](#7-auditar-a-saúde-do-vault-brain_indexmodelint)
8. [Snapshot Git externo e múltiplos vaults locais](#8-snapshot-git-externo-e-múltiplos-vaults-locais)

---

## 1. Criar um novo projeto no cérebro (`meu-saas`)

**Prompt do usuário:**
> "Crie o projeto `meu-saas` no Agent-Brain. Stack: Node.js + PostgreSQL + Next.js. Status ativo, foco inicial na autenticação e cobrança."

**Chamada 1 — Ler `_INDEX.md` (Camada 0) para obter o `hash` atual:**
```json
{
  "name": "brain_index",
  "arguments": {}
}
```

**Resposta esperada:**
```text
Vault: /home/dev/Agentic-Brain [hash:9f3a1c2e]

---
title: Índice Mestre do Vault
type: index
updated: 2026-04-01
---

# Índice de Projetos

| Slug | Projeto | Status | Última Atualização | MOC |
| :--- | :--- | :--- | :--- | :--- |
| `portal-clientes` | Portal de Clientes | active | 2026-04-01 | [[01-Projects/portal-clientes/00-MOC\|MOC]] |
```

**Chamada 2 — Criar `01-Projects/meu-saas/00-MOC.md`:**
```json
{
  "name": "brain_write",
  "arguments": {
    "path": "01-Projects/meu-saas/00-MOC.md",
    "mode": "overwrite",
    "touch_updated": true,
    "content": "---\ntitle: Meu SaaS — MOC\ntype: moc\nproject: meu-saas\nstatus: active\ntags: [meu-saas, nodejs, nextjs, postgres]\nupdated: 2026-04-01\n---\n\n# Meu SaaS\n\nPlataforma SaaS multi-tenant (Node.js + PostgreSQL + Next.js).\n\n## Mapa do Projeto\n- [[01-Projects/meu-saas/01-Active-Context|Contexto Ativo]]\n- [[01-Projects/meu-saas/02-Architecture|Arquitetura]]\n- [[01-Projects/meu-saas/03-Decisions|Decisões (ADRs)]]\n- [[01-Projects/meu-saas/04-Progress|Progresso]]\n"
  }
}
```

**Resposta esperada:**
```text
Wrote 01-Projects/meu-saas/00-MOC.md (452 bytes | hash:a1b2c3d4).
```

**Chamada 3 — Registrar o novo projeto em `_INDEX.md` usando `mode="patch"` + `expected_hash`:**
```json
{
  "name": "brain_write",
  "arguments": {
    "path": "_INDEX.md",
    "mode": "patch",
    "expected_hash": "9f3a1c2e",
    "touch_updated": true,
    "target": "| `portal-clientes` | Portal de Clientes | active | 2026-04-01 | [[01-Projects/portal-clientes/00-MOC\\|MOC]] |",
    "content": "| `portal-clientes` | Portal de Clientes | active | 2026-04-01 | [[01-Projects/portal-clientes/00-MOC\\|MOC]] |\n| `meu-saas` | Meu SaaS | active | 2026-04-10 | [[01-Projects/meu-saas/00-MOC\\|MOC]] |"
  }
}
```

**Resposta esperada:**
```text
Patched _INDEX.md (398 bytes | hash:4b7d9e20).
```

---

## 2. Retomar sessão em ~2k tokens (Camada 0 + Camada 1 `bootstrap_project`)

**Prompt do usuário:**
> "Vamos retomar o projeto `meu-saas`. Onde paramos e qual é o próximo passo?"

**Chamada 1 — Descoberta rápida (Camada 0):**
```json
{
  "name": "brain_index",
  "arguments": {}
}
```

**Chamada 2 — Bootstrap em chamada única (Camada 1):**
```json
{
  "name": "brain_read",
  "arguments": {
    "bootstrap_project": "meu-saas"
  }
}
```

**Resposta esperada:**
```text
=== 01-Projects/meu-saas/00-MOC.md [hash:a1b2c3d4] ===
---
title: Meu SaaS — MOC
type: moc
project: meu-saas
status: active
tags: [meu-saas, nodejs, nextjs, postgres]
updated: 2026-04-10
---
# Meu SaaS
...

=== 01-Projects/meu-saas/01-Active-Context.md [hash:6d2e8f11] ===
---
title: Meu SaaS — Contexto Ativo
type: active-context
project: meu-saas
status: active
updated: 2026-04-10
---
## Foco Atual
- Finalizar webhook idempotente de assinatura e cobertura de testes.

## Próximos Passos
1. Implementar lock por `event_id` no handler de webhooks.
2. Validar política de retry exponencial.
```

> Com apenas ~2k tokens carregados (e ambos os hashes em mãos para edições seguras), o agente já sabe exatamente onde continuar sem varrer nenhum arquivo de código.

---

## 3. Explorar um documento gigante sem estourar contexto (`outline` → `section`)

**Prompt do usuário:**
> "Consulte no catálogo da API do `meu-saas` como ficou definido o fluxo de OAuth2, sem ler o arquivo inteiro."

**Chamada 1 — Extrair apenas o sumário estrutural (`outline=true`):**
```json
{
  "name": "brain_read",
  "arguments": {
    "path": "01-Projects/meu-saas/05-Sessions/2026-03-10-catalogo-api.md",
    "outline": true
  }
}
```

**Resposta esperada:**
```text
[Outline: 01-Projects/meu-saas/05-Sessions/2026-03-10-catalogo-api.md | 920 lines | hash:7c4e2d1a]
L10: # Catálogo Técnico da API — Meu SaaS
L22: ## Visão Geral de Domínios
L68: ## Autenticação OAuth2
L112: ### Renovação de Refresh Token
L145: ## Endpoints de Cobrança e Webhooks
L410: ## Relatórios e Exportações Assíncronas
L780: ## Códigos de Erro Padronizados
```

**Chamada 2 — Ler cirurgicamente apenas a seção desejada:**
```json
{
  "name": "brain_read",
  "arguments": {
    "path": "01-Projects/meu-saas/05-Sessions/2026-03-10-catalogo-api.md",
    "section": "Autenticação OAuth2"
  }
}
```

**Resposta esperada:**
```text
[Section "Autenticação OAuth2" Lines 68-144 of 920 | hash:7c4e2d1a]
68: ## Autenticação OAuth2
69: Fluxo Authorization Code com PKCE obrigatório para clientes SPA...
...
112: ### Renovação de Refresh Token
113: Rotação com detecção de reutilização e revogação da família de tokens...
```

> Em uma nota de 920 linhas (~43 KB), o agente leu apenas o outline (~370 tokens) + a seção exata (~450 tokens), economizando mais de 90% da janela de contexto.

---

## 4. Busca BM25 ranqueada, filtro por `tag` e regex multilinha (`^## `)

### 4.1 Busca por termos com ranking BM25

**Prompt do usuário:**
> "Onde documentamos a estratégia de idempotência e retry de webhooks no vault?"

**Chamada MCP:**
```json
{
  "name": "brain_search",
  "arguments": {
    "query": "webhook retry idempotency",
    "max_matches": 10,
    "max_per_file": 3
  }
}
```

**Resposta esperada:**
```text
Matches (4 lines in 2 files, ranked):
01-Projects/meu-saas/03-Decisions.md:29: ## ADR-004: Idempotência e retry exponencial em webhooks
01-Projects/meu-saas/03-Decisions.md:34: Persistir `event_id` com índice único antes de enfileirar retry...
01-Projects/meu-saas/01-Active-Context.md:14: - Finalizar webhook idempotente de assinatura e cobertura de testes.
02-Knowledge/Patterns/Webhooks.md:8: ### Estratégia padrão de retry e idempotency key
```

### 4.2 Listar notas por `tag` no frontmatter

**Prompt do usuário:**
> "Quais notas do vault estão marcadas com a tag `adr`?"

**Chamada MCP:**
```json
{
  "name": "brain_search",
  "arguments": {
    "tag": "adr"
  }
}
```

**Resposta esperada:**
```text
Files with tag "adr" (2):
01-Projects/meu-saas/03-Decisions.md | title: Meu SaaS — Decisões (ADRs) | updated: 2026-04-10
01-Projects/portal-clientes/03-Decisions.md | title: Portal de Clientes — Decisões | updated: 2026-04-01
```

### 4.3 Busca por regex multilinha (`^## `)

**Prompt do usuário:**
> "Liste todos os títulos de ADRs dentro do projeto `meu-saas`."

**Chamada MCP:**
```json
{
  "name": "brain_search",
  "arguments": {
    "query": "^## ADR-\\d+",
    "subpath": "01-Projects/meu-saas",
    "max_per_file": 10
  }
}
```

**Resposta esperada:**
```text
Matches (4 lines in 1 files, ranked):
01-Projects/meu-saas/03-Decisions.md:10: ## ADR-001: Banco relacional único com schema multi-tenant
01-Projects/meu-saas/03-Decisions.md:18: ## ADR-002: Autenticação OAuth2 + PKCE
01-Projects/meu-saas/03-Decisions.md:24: ## ADR-003: Filas assíncronas para exportação
01-Projects/meu-saas/03-Decisions.md:29: ## ADR-004: Idempotência e retry exponencial em webhooks
```

---

## 5. Navegar pelo grafo Obsidian com `[[wikilinks]]` e `with_links=true`

**Prompt do usuário:**
> "Abra a nota `[[Webhooks]]` e me mostre quais projetos e notas apontam para ela."

**Chamada MCP:**
```json
{
  "name": "brain_read",
  "arguments": {
    "path": "[[Webhooks]]",
    "with_links": true
  }
}
```

**Resposta esperada:**
```text
[File: 02-Knowledge/Patterns/Webhooks.md | 48 lines | hash:5e8f1a09]
---
title: Padrões de Webhooks Resilientes
type: pattern
tags: [webhooks, backend, resiliencia]
updated: 2026-03-28
---
# Padrões de Webhooks Resilientes
...

--- Links ---
Outgoing: 02-Knowledge/Stack/NodeJS.md
Backlinks: 01-Projects/meu-saas/02-Architecture.md, 01-Projects/meu-saas/03-Decisions.md
```

---

## 6. Salvar e compactar com segurança (`expected_hash` + `mode="patch"` + `touch_updated`)

**Prompt do usuário:**
> "Salve no cérebro que concluímos o lock por `event_id` no `meu-saas` e atualize a data da nota."

**Chamada MCP (sucesso com controle otimista):**
```json
{
  "name": "brain_write",
  "arguments": {
    "path": "01-Projects/meu-saas/01-Active-Context.md",
    "mode": "patch",
    "expected_hash": "6d2e8f11",
    "touch_updated": true,
    "target": "1. Implementar lock por `event_id` no handler de webhooks.\n2. Validar política de retry exponencial.",
    "content": "1. Validar política de retry exponencial (lock por `event_id` concluído — ver [[04-Progress]])."
  }
}
```

**Resposta esperada:**
```text
Patched 01-Projects/meu-saas/01-Active-Context.md (518 bytes | hash:e3a91c04).
```

### Proteção contra sobrescrita concorrente (`Hash mismatch`)

Se outra sessão (ou você no Obsidian) tiver editado o arquivo nesse meio tempo, `brain_write` recusa a gravação antes de tocar no disco:

```text
Error: Hash mismatch for "01-Projects/meu-saas/01-Active-Context.md": expected 6d2e8f11, actual 99cc88dd. Re-read the file before writing.
```

### Bloqueio automático de segredos

Se um agente tentar gravar acidentalmente uma senha ou chave real (ex.: `DB_PASSWORD=S3nhaFicticiaExemplo99`), o servidor bloqueia a escrita imediatamente:

```text
Error: Blocked: content appears to contain a secret (env_secret_assignment).
```

*(Placeholders seguros como `DB_PASSWORD=<DEFINIR_NO_ENV>` ou `API_KEY=${API_KEY}` continuam permitidos normalmente para documentação.)*

---

## 7. Auditar a saúde do vault (`brain_index(mode="lint")`)

**Prompt do usuário:**
> "Rode um health-check completo no Agent-Brain."

**Chamada MCP:**
```json
{
  "name": "brain_index",
  "arguments": {
    "mode": "lint"
  }
}
```

**Resposta esperada (quando há problemas a corrigir):**
```text
Vault Lint: 3 issue(s) across 23 markdown files:

[line_budgets] (1)
- 01-Projects/meu-saas/01-Active-Context.md: 118 lines (budget <= 100)

[broken_links] (1)
- 01-Projects/meu-saas/02-Architecture.md: [[Diagrama-Antigo]]

[orphan_notes] (1)
- 02-Knowledge/Stack/Redis-Cache.md
```

**Resposta esperada (vault 100% saudável):**
```text
Vault Lint: OK (0 issues across 23 markdown files).
```

> Você também pode restringir o lint a um único projeto passando `"subpath": "01-Projects/meu-saas"`.

---

## 8. Snapshot Git externo e múltiplos vaults locais

### Versionar vault em nuvem via Git externo (sem `.git/` dentro da nuvem)

**Windows (PowerShell):**
```powershell
$env:AGENTIC_BRAIN_VAULT = "C:\Users\<seu-usuario>\Agentic-Brain"
$env:AGENTIC_BRAIN_GIT_DIR = "C:\Users\<seu-usuario>\.agentic-brain-git"

.\scripts\brain-snapshot.ps1 status
.\scripts\brain-snapshot.ps1 diff
.\scripts\brain-snapshot.ps1 commit "chore: compacta contexto do projeto meu-saas"
.\scripts\brain-snapshot.ps1 log -Limit 5
```

**Linux / macOS (Bash):**
```bash
export AGENTIC_BRAIN_VAULT="$HOME/Agentic-Brain"
export AGENTIC_BRAIN_GIT_DIR="$HOME/.agentic-brain-git"

./scripts/brain-snapshot.sh status
./scripts/brain-snapshot.sh diff
./scripts/brain-snapshot.sh commit "chore: compacta contexto do projeto meu-saas"
./scripts/brain-snapshot.sh log 5
```

### Alternar entre múltiplos vaults locais

Você pode apontar sessões ou servidores MCP distintos para vaults totalmente separados apenas mudando `AGENTIC_BRAIN_VAULT` (ou o argumento posicional CLI):

```bash
# Vault pessoal
AGENTIC_BRAIN_VAULT="$HOME/Agentic-Brain-Pessoal" node ~/agent-brain/src/server.mjs

# Vault de trabalho (via argumento posicional)
node ~/agent-brain/src/server.mjs "$HOME/Agentic-Brain-Trabalho"
```
