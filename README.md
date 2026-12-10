# 🧠 Agent-Brain

**Segundo Cérebro Multi-Projeto em Markdown/Obsidian via MCP (Model Context Protocol)** — memória persistente, estruturada em 3 camadas e legível por humanos para agentes de IA, com **zero dependências externas** e **85% a 95% de economia de tokens**.

[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-0ea5e9)](#)
[![MCP 2025-11-25](https://img.shields.io/badge/MCP-2025--11--25-8b5cf6)](https://modelcontextprotocol.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b)](LICENSE)

---

## O que é o Agent-Brain?

Agentes de IA perdem contexto a cada nova sessão e desperdiçam dezenas de milhares de tokens reexplorando repositórios do zero — ou poluem projetos com arquivos temporários de memória espalhados por múltiplos repositórios.

O **Agent-Brain** resolve isso com um **vault centralizado único** em Markdown puro (compatível com **Obsidian**, mas sem exigir Obsidian instalado ou aberto) exposto por um servidor **MCP dedicado v2** ultraenxuto:

- **Memória multi-projeto centralizada:** arquitetura, contexto ativo, decisões (ADRs), histórico de progresso e padrões reutilizáveis vivem em um único vault — nunca dentro dos repositórios de código.
- **Progressive Disclosure em 3 camadas:** o agente carrega apenas o mínimo necessário (~2k tokens no bootstrap) e aprofunda sob demanda com busca BM25 e leitura cirúrgica por seção ou outline.
- **Legível e editável por humanos e agentes:** notas Markdown com YAML frontmatter e `[[wikilinks]]`, com controle de concorrência otimista (`expected_hash`) e escrita atômica.
- **Seguro por padrão:** trava estrita de caminho contra path traversal/symlinks e bloqueio automático de segredos (12 regras) antes de gravar qualquer nota.
- **Zero dependências (`node:*` puro):** inicialização instantânea em Windows, macOS e Linux, imune ao bug de `roots/list`.

---

## Compatibilidade

Funciona com praticamente qualquer cliente MCP moderno via `stdio` nativo (e também no ChatGPT Web via bridge HTTP/SSE):

| Cliente / Ecossistema | Transporte | Suporte | Observação |
| :--- | :---: | :---: | :--- |
| **Claude Code** | `stdio` | ✅ Nativo | Suporta `CLAUDE.md` + hook `PreCompact` |
| **Claude Desktop** | `stdio` | ✅ Nativo | Configuração via `claude_desktop_config.json` |
| **Gemini CLI** | `stdio` | ✅ Nativo | Configuração via `~/.gemini/settings.json` + `GEMINI.md` |
| **Antigravity / Antigravity IDE** | `stdio` | ✅ Nativo | `mcp_config.json` (CLI e IDE) |
| **OpenAI Codex CLI** | `stdio` | ✅ Nativo | Configuração TOML em `~/.codex/config.toml` + `AGENTS.md` |
| **ChatGPT Web / Business / Enterprise** | HTTP / SSE | ✅ Via bridge | Via `supergateway` (`streamableHttp`) ou `mcp-proxy` + túnel HTTPS |
| **Grok CLI / Grok Build** | `stdio` | ✅ Nativo | `~/.grok/config.toml` ou `.mcp.json` |
| **Cursor** | `stdio` | ✅ Nativo | `~/.cursor/mcp.json` ou `.cursor/mcp.json` |
| **Windsurf** | `stdio` | ✅ Nativo | `~/.codeium/windsurf/mcp_config.json` |
| **VS Code (Copilot / Cline / Roo Code)** | `stdio` | ✅ Nativo | `.vscode/mcp.json` / `cline_mcp_settings.json` |
| **OpenCode** | `stdio` | ✅ Nativo | `~/.config/opencode/opencode.json` |
| **Orca (Multi-Bot)** | `stdio` | ✅ Nativo | Global (sem duplicar schemas) ou isolado por bot |

---

## Vaults Locais, em Nuvem e Múltiplos Vaults

O Agent-Brain **não depende de nuvem** nem de nenhum provedor específico — você escolhe onde armazenar seus arquivos Markdown:

- **100% Local:** `~/Agentic-Brain` (Linux/macOS) ou `C:\Users\<seu-usuario>\Agentic-Brain` (Windows), com Git convencional se desejar.
- **Sincronizado em Nuvem:** **Google Drive**, **OneDrive**, **iCloud Drive**, **Syncthing** ou **Obsidian Sync**. A escrita atômica inclui retries para locks transitórios do Windows/Drive, e os scripts `brain-snapshot.ps1` / `brain-snapshot.sh` oferecem versionamento via **Git externo** (mantendo `.git/` fora da pasta sincronizada).
- **Múltiplos Vaults:** defina `AGENTIC_BRAIN_VAULT` (ou passe o caminho como argumento CLI) para manter vaults separados — por exemplo, `agent-brain-personal` e `agent-brain-work` no mesmo agente.
- **Obsidian opcional:** funciona perfeitamente com o Obsidian aberto, fechado ou sequer instalado.

---

## Arquitetura em 3 Camadas (Progressive Disclosure)

```mermaid
flowchart LR
    A["Sessão do Agente"] --> L0["Camada 0: Descoberta & Saúde<br/>brain_index (~284 tokens)<br/>_INDEX.md / mode='lint'"]
    L0 --> L1["Camada 1: Bootstrap do Projeto<br/>brain_read(bootstrap_project)<br/>00-MOC + 01-Active-Context (~1.710 tokens)"]
    L1 -->|"Somente sob demanda"| L2["Camada 2: Aprofundamento Cirúrgico<br/>brain_search (BM25 / tag / regex)<br/>brain_read (outline / section / lines / [[wikilinks]])"]
    L2 --> W["Persistência Segura<br/>brain_write (atomic + expected_hash + secret guard)"]
```

```text
Vault/
├── _INDEX.md                         # Camada 0: mapa mestre de todos os projetos
├── 00-System/
│   ├── Protocol.md                   # Regras de leitura, compactação e convenções
│   └── Templates/                    # Templates padronizados com YAML frontmatter
├── 01-Projects/
│   └── <slug>/
│       ├── 00-MOC.md                 # Camada 1 (<= 60 linhas): visão geral + links
│       ├── 01-Active-Context.md      # Camada 1 (<= 100 linhas): estado atual vivo
│       ├── 02-Architecture.md        # Camada 2 (<= 150 linhas): stack, rotas, comandos
│       ├── 03-Decisions.md           # Camada 2: registro de ADRs
│       ├── 04-Progress.md            # Camada 2: marcos datados (YYYY-MM-DD)
│       └── 05-Sessions/              # Camada 2: catálogos extensos e handoffs
├── 02-Knowledge/                     # Camada 2: preferências, padrões e stack cross-project
└── 03-Archive/                       # Projetos encerrados (fora da busca por padrão)
```

---

## As 4 Tools MCP (v2)

Todo o servidor é exposto em apenas **4 tools** (~667 tokens totais de JSON Schema), com `ToolAnnotations` (MCP `2025-11-25`) e `instructions` compacto:

| Tool | Papel | Principais Recursos v2 |
| :--- | :--- | :--- |
| **`brain_index`** | Camada 0 — Descoberta & Auditoria | Lê `_INDEX.md` com `hash`, lista subpastas com tamanhos ou executa **`mode="lint"`** em passagem única $O(N)$ (line budgets, wikilinks quebrados, projetos não indexados, frontmatter ausente, projetos inativos >30d e notas órfãs). |
| **`brain_read`** | Camada 1 & 2 — Leitura Cirúrgica | **`bootstrap_project`** (MOC + Active Context em 1 chamada), resolução de **`[[wikilinks]]`**, **`outline=true`** (apenas headings + linhas), **`section`** (extração por título), **`start_line`/`end_line`**, orçamento **`max_chars`** (padrão 12.000) e **`with_links=true`** (outgoing + backlinks). |
| **`brain_search`** | Camada 2 — Busca Ranqueada | Ranking **BM25** ($k_1=1.5, b=0.75$) com bônus em título/tags/headings/corpo, filtro **`tag`** no frontmatter YAML, detecção automática de **regex multilinha**, escopo por `subpath`, `include_archive`, `max_matches` e `max_per_file`. |
| **`brain_write`** | Persistência Segura | Modos `overwrite`, `append` e `patch` (exige alvo único + compatibilidade automática LF/CRLF), **escrita atômica** com retries, trava otimista **`expected_hash`** (SHA-256 de 8 chars), **`touch_updated=true`** e **bloqueio automático de segredos** (12 regras com isenção de placeholders). |

---

## Quick Start (3 Passos)

### 1. Clone o repositório

```bash
git clone https://github.com/flameuss/agentic-brain.git ~/agent-brain
```

> Não há etapa de `npm install`: o servidor usa exclusivamente módulos nativos do Node.js >= 18.

### 2. Inicialize o seu vault

**Linux / macOS:**
```bash
node ~/agent-brain/scripts/init-vault.mjs ~/Agentic-Brain
```

**Windows (PowerShell):**
```powershell
node C:\Users\<seu-usuario>\agent-brain\scripts\init-vault.mjs C:\Users\<seu-usuario>\Agentic-Brain
```

### 3. Conecte ao seu agente MCP

Exemplo rápido para **Claude Code** (`~/.claude.json`), **Cursor** ou **Claude Desktop**:

```json
{
  "mcpServers": {
    "agent-brain": {
      "command": "node",
      "args": ["/caminho/para/agent-brain/src/server.mjs"],
      "env": {
        "AGENTIC_BRAIN_VAULT": "/caminho/para/Agentic-Brain"
      }
    }
  }
}
```

> Para instruções detalhadas de todos os 12 clientes (incluindo Windows, Codex TOML, ChatGPT Web via HTTP/SSE e Orca Global vs Por Bot), consulte o [Guia de Instalação](docs/INSTALLATION.md).

---

## Taxa de Economia Real (Benchmarks Medidos)

Medições coletadas em um **projeto corporativo real multi-repositório (3 repos: .NET 8 + Next.js 14 + Vite/React 19)** com vault de 23 notas Markdown (incluindo catálogo técnico de 43,6 KB):

| Dimensão Medida | Baseline (Sem Agent-Brain / Genérico) | Com Agent-Brain v2 | Economia / Ganho |
| :--- | :--- | :--- | :---: |
| **Bootstrap de sessão multi-repo** | ~30.000 – 80.000 tokens (exploração fria) | **~1.994 tokens** (L0 ~284 + L1 ~1.710) | **-85% a -95%** |
| **Exploração de nota grande (43,6 KB)** | 43.214 chars (~10.804 tokens) | **1.483 chars (~371 tokens)** via `outline=true` | **-96,57% (29,1× menor)** |
| **Overhead fixo de schema MCP / turno** | ~3.510 tokens (16 tools `server-filesystem`) | **~667 tokens** (4 tools, 2.668 chars) | **-81%** *(até -90% vs duplicado)* |
| **Health-check `mode="lint"` (23 notas)** | ~11.000 ms (passagem $O(N^2)$ em nuvem) | **641 ms** (passagem única $O(N)$) | **~17× mais rápido** |

Veja a análise completa, metodologia e projeções mensais em [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

---

## Documentação Completa

- 📘 **[Guia de Instalação (`docs/INSTALLATION.md`)](docs/INSTALLATION.md)** — Setup copiável para Claude Code, Claude Desktop, Gemini CLI, Antigravity, Codex CLI, ChatGPT Web (HTTP/SSE), Grok, Cursor, Windsurf, VS Code, OpenCode e Orca (Global vs Por Bot, automações e Git externo).
- 🛠️ **[Exemplos de Uso (`docs/USAGE_EXAMPLES.md`)](docs/USAGE_EXAMPLES.md)** — 8 cenários práticos com prompt do usuário, chamada MCP JSON e resposta esperada.
- 📊 **[Benchmarks & Economia de Tokens (`docs/BENCHMARKS.md`)](docs/BENCHMARKS.md)** — Tabelas comparativas, impacto de desduplicação no Orca, latência de lint e projeção mensal.
- 🏗️ **[Arquitetura Técnica (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md)** — Design modular (`src/server.mjs` + `src/lib/*`), protocolo MCP 2025-11-25, segurança em profundidade, escrita atômica e Git externo.

---

## Licença

Distribuído sob a licença **MIT**. Consulte o arquivo `LICENSE` para mais detalhes.
