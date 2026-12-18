<div align="center">

# 🧠 Agentic-Brain *(Apêndice em Português — PT-BR)*

**Servidor MCP zero-dependências e Segundo Cérebro em Markdown/Obsidian para agentes de IA multi-projeto.**

*Dê ao Claude, Gemini, Codex, Grok, Cursor e Orca memória persistente e legível por humanos entre sessões — reduzindo o consumo de tokens no bootstrap em **85% a 95%** com Progressive Disclosure em 3 camadas.*

[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-Zero-0ea5e9)](#-arquitetura-e-segurança)
[![MCP 2025-11-25](https://img.shields.io/badge/MCP-2025--11--25-8b5cf6)](https://modelcontextprotocol.io/)
[![Tests: 76/76](https://img.shields.io/badge/Tests-76%2F76%20Passing-22c55e)](#-testes-e-desenvolvimento)
[![Version: 2.5.0](https://img.shields.io/badge/Version-2.5.0-6366f1)](#-novidades-da-v25)
[![License: MIT](https://img.shields.io/badge/License-MIT-f59e0b)](../LICENSE)

🇺🇸 **[English (README principal)](../README.md)** · 🇧🇷 **Português (PT-BR)** *(esta página)*

[Quick Start](#-quick-start-60-segundos) · [Plugins & Qualquer LLM](#-plugins-e-setup-universal-multi-llm) · [Novidades da v2.5](#-novidades-da-v25) · [Tools MCP](#️-as-4-tools-mcp-667-tokens) · [Benchmarks](#-taxa-de-economia-real-benchmarks-medidos) · [Por que sem Banco Vetorial?](#-por-que-não-usamos-banco-vetorial-por-padrão) · [Instalação](INSTALLATION.md) · [Arquitetura](ARCHITECTURE.md)

</div>

---

## 🧭 O que é o Agentic-Brain?

Agentes de IA começam cada nova sessão com amnésia — desperdiçando **30.000 a 80.000+ tokens** reexplorando repositórios do zero, ou espalhando arquivos temporários de memória dentro dos seus repositórios Git.

O **Agentic-Brain** resolve isso com um **vault Markdown único e segregado por projeto** (100% compatível com **Obsidian**, mas sem exigir Obsidian instalado ou aberto) exposto por um servidor **MCP (Model Context Protocol) v2** ultraenxuto:

- **Um vault centralizado, zero poluição nos repositórios:** arquitetura, contexto ativo, ADRs, marcos de progresso e padrões reutilizáveis vivem em um único lugar — nunca dentro dos projetos de código.
- **Progressive Disclosure em 3 camadas:** o agente carrega apenas o mínimo necessário (~2k tokens no bootstrap) e aprofunda sob demanda via busca BM25, sumário (`outline`), extração por seção (`section`) ou `[[wikilinks]]`.
- **Local-first, pronto para nuvem e múltiplos vaults:** funciona em pastas 100% locais (`~/Agentic-Brain`), pastas sincronizadas (**Google Drive, OneDrive, iCloud, Syncthing, Obsidian Sync**) ou múltiplos vaults independentes (ex.: pessoal e trabalho) via `AGENTIC_BRAIN_VAULT`.
- **Zero dependências externas (`node:*` puro):** inicia em `< 40 ms`, consome `~20 MB de RAM`, roda nativamente em Windows/macOS/Linux e é imune ao bug de override de `roots/list`.
- **Seguro por padrão:** trava estrita contra path traversal/symlinks/NTFS junctions (`realpathSync`), bloqueio automático de segredos (12 regras com isenção de placeholders), escrita atômica e controle otimista de concorrência (`expected_hash`).

---

## 📊 Taxa de Economia Real (Benchmarks Medidos)

Medições coletadas em um **projeto corporativo real multi-repositório (3 repos: .NET 8 + Next.js 14 + Vite/React 19)** com vault de 23 notas Markdown incluindo um catálogo técnico de **43,6 KB (43.214 chars)**:

| Dimensão Medida | Baseline (Sem Agentic-Brain / MCP Genérico) | Com Agentic-Brain v2 | Ganho Medido |
| :--- | :--- | :--- | :---: |
| **Bootstrap de sessão multi-repo** | ~30.000 – 80.000 tokens (exploração fria) | **~1.994 tokens** (L0 ~284 + L1 ~1.710) | **-85% a -95%** |
| **Exploração de nota grande (43,6 KB)** | 43.214 chars (~10.804 tokens) | **1.483 chars (~371 tokens)** via `outline=true` | **-96,57% (29,1× menor)** |
| **Overhead fixo de schema MCP / turno** | ~3.510 tokens (`server-filesystem`, 16 tools) | **~667 tokens** (4 tools, 2.668 chars) | **-81%** *(até -90% vs duplicado)* |
| **Health-check `mode="lint"` (23 notas)** | ~11.000 ms (passagem $O(N^2)$ no Google Drive) | **641 ms** (passagem única $O(N)$) | **~17× mais rápido** |
| **Turnos perdidos com `roots/list`** | 1+ turno desperdiçado por sessão | **0 turnos** (travado no vault) | **100% eliminado** |

> Metodologia detalhada, impacto da desduplicação no Orca (`-50%` por turno) e projeção mensal: [docs/BENCHMARKS.md](BENCHMARKS.md).

---

## 🚀 Quick Start (60 Segundos)

### Pré-requisitos
- **Node.js >= 18** (sem etapa de `npm install`; módulos nativos ESM puros).
- **Obsidian** é opcional — ótimo para visualizar o grafo de notas, nunca obrigatório para o servidor rodar.

### 1. Clone o repositório

```bash
git clone https://github.com/flameuss/agentic-brain.git ~/agentic-brain
```

### 2. Inicialize o seu vault (local ou em nuvem)

**Linux / macOS:**
```bash
node ~/agentic-brain/scripts/init-vault.mjs ~/Agentic-Brain
```

**Windows (PowerShell):**
```powershell
node C:\Users\<seu-usuario>\agentic-brain\scripts\init-vault.mjs C:\Users\<seu-usuario>\Agentic-Brain
```

### 3. Conecte ao seu agente (1 comando ou plugin nativo)

**Opção A — Instalador em 1 comando para QUALQUER cliente MCP suportado (`setup.mjs --client`):**
```bash
# Pré-visualize com --plan e aplique de forma idempotente com backup automático (--apply)
node scripts/setup.mjs setup --client cursor --vault "/caminho/para/Agentic-Brain" --apply
```
Clientes suportados em `--client`: `claude-code`, `claude-desktop`, `antigravity`, `gemini-cli`, `codex`, `grok`, `cursor`, `windsurf`, `vscode`, `opencode`.

**Opção B — Plugin Nativo (Claude Code, OpenAI Codex, Antigravity):**
```bash
# Marketplace Claude Code
claude plugin marketplace add flameuss/agentic-brain
claude plugin install agentic-brain@agentic-brain

# Marketplace OpenAI Codex
codex plugin marketplace add flameuss/agentic-brain
codex plugin add agentic-brain@agentic-brain

# Antigravity (copie ou faça symlink de plugins/antigravity/ em ~/.gemini/config/plugins/agentic-brain/)
```

**Opção C — Configuração MCP manual (qualquer cliente JSON ou TOML):**
```json
{
  "mcpServers": {
    "agentic-brain": {
      "command": "node",
      "args": ["/caminho/para/agentic-brain/src/server.mjs"],
      "env": {
        "AGENTIC_BRAIN_VAULT": "/caminho/para/Agentic-Brain"
      }
    }
  }
}
```

```toml
[mcp_servers.agentic-brain]
command = "node"
args = ["/caminho/para/agentic-brain/src/server.mjs"]
env = { AGENTIC_BRAIN_VAULT = "/caminho/para/Agentic-Brain" }
```

> **Regra de Ouro no Orca (Global vs Por Bot):** para disponibilizar o `agentic-brain` **globalmente para todos os bots e workers sem duplicar schemas de tools**, configure no arquivo global do agente subjacente (`~/.claude.json`, `~/.gemini/config/mcp_config.json`, `~/.codex/config.toml`) e **não** adicione duplicado via `orca bot tools add` (nem ligue um plugin junto com uma entrada MCP global — rode `node scripts/setup.mjs doctor` para conferir). Veja [docs/INSTALLATION.md](INSTALLATION.md) para detalhes de todos os 12 clientes, ChatGPT Web via HTTP/SSE e automações.

### 4. Valide a instalação

```bash
cd ~/agentic-brain && npm test
# Esperado: 76/76 testes passando, 0 falhas (v2.5)
node scripts/setup.mjs doctor
```

---

## 🧩 Plugins e Setup Universal Multi-LLM

Não existe um formato único de plugin aceito por todos os fornecedores de IA (cada ecossistema define o seu manifesto, e vários clientes MCP nem possuem sistema de plugins). O **Agentic-Brain** resolve isso mantendo **um único núcleo MCP zero-dependências (`src/server.mjs`)** empacotado para todos os ecossistemas:

| Cliente / Ecossistema | Forma de Instalação | Transporte | Observações |
| :--- | :--- | :---: | :--- |
| **Claude Code** | **Plugin Nativo** ([`plugins/claude-code/`](../plugins/claude-code/README.md) + marketplace) ou `setup.mjs --client claude-code` | `stdio` | MCP + `SessionStart` + `PreToolUse` read-guard + `PreCompact` + Skill |
| **OpenAI Codex** | **Plugin Nativo** ([`plugins/codex/`](../plugins/codex/README.md) + marketplace) ou `setup.mjs --client codex` | `stdio` | MCP + `SessionStart` + `PreCompact` + Skill (confie nos hooks em `/hooks`) |
| **Antigravity (App / IDE / CLI)** | **Plugin Nativo** ([`plugins/antigravity/`](../plugins/antigravity/README.md)) ou `setup.mjs --client antigravity` | `stdio` | `plugin.json` + `mcp_config.json` + `hooks.json` na raiz + Rule + Skill |
| **Claude Desktop** | `setup.mjs --client claude-desktop` | `stdio` | `claude_desktop_config.json` |
| **Gemini CLI** | `setup.mjs --client gemini-cli` | `stdio` | `~/.gemini/settings.json` + `~/.gemini/GEMINI.md` |
| **Grok CLI / Grok Build** | `setup.mjs --client grok` | `stdio` | `~/.grok/config.toml` |
| **Cursor** | `setup.mjs --client cursor` | `stdio` | `~/.cursor/mcp.json` |
| **Windsurf** | `setup.mjs --client windsurf` | `stdio` | `~/.codeium/windsurf/mcp_config.json` |
| **VS Code (Copilot / Cline / Roo)** | `setup.mjs --client vscode` | `stdio` | `.vscode/mcp.json` (`servers`) |
| **OpenCode** | `setup.mjs --client opencode` | `stdio` | `~/.config/opencode/opencode.json` (`mcp`) |
| **ChatGPT Web / Business / Enterprise** | Bridge HTTP / SSE | HTTP / SSE | `supergateway` (`streamableHttp` + `--apiKey`) ou `mcp-proxy` + túnel HTTPS |
| **Orca (Multi-Bot)** | Herança global dos agentes | `stdio` | Compartilha 1 servidor MCP + 1 vault entre Claude, Gemini/Antigravity e Codex |

> Todos os 3 plugins nativos e os catálogos de marketplace são gerados a partir de uma única fonte da verdade via `npm run render-plugins` e validados contra drift em `npm run check-plugins` (e no `npm test`). Veja [`plugins/README.md`](../plugins/README.md).

---

## 🛠️ As 4 Tools MCP (~667 Tokens)

Todo o servidor é exposto em apenas **4 tools** (`2.668 chars` / `~667 tokens` totais de JSON Schema), com `ToolAnnotations` da spec MCP `2025-11-25`, `additionalProperties: false` e `initialize.instructions` compacto (`245 chars` / `~62 tokens`):

| Tool | Annotations | Papel e Principais Parâmetros |
| :--- | :--- | :--- |
| **`brain_index`** | `readOnly` · `idempotent` | **Camada 0 — Descoberta & Saúde.** Lê `_INDEX.md` com `hash`, lista subpastas via `subpath` ou executa `mode="lint"` em passagem única $O(N)$ (limites de linhas, `[[wikilinks]]` quebrados, projetos não indexados, frontmatter ausente, projetos inativos >30d, notas órfãs, `expired_notes`, `stale_notes` e `code_stale` / `source_unknown` via `source_files`). |
| **`brain_read`** | `readOnly` · `idempotent` | **Camada 1 & 2 — Leitura Cirúrgica.** `bootstrap_project` (carrega `00-MOC.md` + `01-Active-Context.md` em 1 chamada), `path` (caminho relativo ou `[[wikilink]]`), `outline=true` (apenas headings + linha), `section` (extrai 1 seção), `start_line`/`end_line`, teto `max_chars` (padrão `12000`) e `with_links=true` (outgoing + backlinks). |
| **`brain_search`** | `readOnly` · `idempotent` | **Camada 2 — Busca Ranqueada.** **BM25** em Node puro ($k_1=1.5, b=0.75$) com bônus por título/tags/headings/corpo, filtro `tag` no frontmatter, detecção automática de regex multilinha (`^`, `$`, `\|`), penalização leve (`×0.6`) e marcação `[stale]`/`[expired]`, escopo `subpath`, `include_archive`, `max_matches` e `max_per_file`. |
| **`brain_write`** | `write` · `closedWorld` | **Persistência Segura.** Modos `overwrite`, `append` e `patch` não ambíguo (falha em 0 ou >1 ocorrências + preservação LF/CRLF), escrita atômica `.tmp` com retries no Windows, trava otimista `expected_hash`, `touch_updated=true`, bloqueio de segredos em 12 regras e até 3 sugestões `similar_existing_pages` ao criar nota nova. |

---

## 🏗️ Arquitetura em 3 Camadas (Progressive Disclosure)

```mermaid
flowchart LR
    A["Sessão do Agente"] --> L0["Camada 0: Descoberta & Saúde<br/>brain_index (~284 tokens)<br/>_INDEX.md / mode='lint'"]
    L0 --> L1["Camada 1: Bootstrap do Projeto<br/>brain_read(bootstrap_project)<br/>00-MOC + 01-Active-Context (~1.710 tokens)"]
    L1 -->|"Somente sob demanda"| L2["Camada 2: Aprofundamento Cirúrgico<br/>brain_search (BM25 / tag / regex)<br/>brain_read (outline / section / lines / [[wikilinks]])"]
    L2 --> W["Persistência Segura<br/>brain_write (atomic + expected_hash + secret guard)"]
```

```text
Agentic-Brain/
├── llms.txt                          # Manifesto global para agentes
├── _INDEX.md                         # Camada 0: catálogo de projetos ativos
├── 00-System/
│   ├── Protocol.md                   # Regras de leitura, compactação e segurança
│   └── Templates/                    # 7 templates Markdown + YAML frontmatter
├── 01-Projects/
│   └── <slug-do-projeto>/            # Contexto isolado por projeto
│       ├── 00-MOC.md                 # Camada 1 (<= 60 linhas): mapa + resumo executivo
│       ├── 01-Active-Context.md      # Camada 1 (<= 100 linhas): estado vivo atual
│       ├── 02-Architecture.md        # Camada 2 (<= 150 linhas): stack, rotas, comandos
│       ├── 03-Decisions.md           # Camada 2: ADRs numerados
│       ├── 04-Progress.md            # Camada 2: marcos datados (YYYY-MM-DD)
│       └── 05-Sessions/              # Camada 2: investigações longas e catálogos
├── 02-Knowledge/                     # Camada 2: Preferências, Padrões e Stack cross-project
└── 03-Archive/                       # Projetos encerrados (fora da busca padrão)
```

---

## 🧠 Por que NÃO usamos Banco Vetorial por Padrão?

Uma dúvida natural é: *"Adicionar um banco de dados vetorial não deixaria o Agentic-Brain mais rápido e mais assertivo?"*  
**Não por padrão — e essa é uma decisão arquitetural intencional, baseada em benchmarks reais e no desenho segregado do vault.**

### 1. A segregação por projeto já resolve ~90% do problema de escala
Como cada projeto vive isolado em `01-Projects/<slug>/` e projetos encerrados vão para `03-Archive/` (ignorado por padrão), mesmo que o vault cresça para **30+ projetos (500+ notas)**:
- A **Camada 0 (`_INDEX.md`)** cresce apenas 1 linha por projeto (~500 tokens mesmo com 30 projetos).
- A **Camada 1 (`00-MOC.md` + `01-Active-Context.md`)** permanece **$O(1)$ constante** (<= 160 linhas no total).
- Buscas na **Camada 2** focam diretamente em `subpath: "01-Projects/<slug>"`.

### 2. O que mostram benchmarks modernos (LoCoMo, LongMemEval e BEIR)
- **RAG vetorial puro perde 25%–30% de precisão em memória temporal/multi-hop:** distância de cosseno ignora cronologia (qual ADR substituiu uma decisão antiga) e falha em termos exatos, códigos de erro, slugs e nomes de variáveis.
- **Markdown + `[[wikilinks]]` deve ser sempre a Fonte Única da Verdade:** os principais projetos de memória de agentes (`basic-memory`, `qmd`, `engram`, fluxos do Claude Code) separam armazenamento de índice — o Markdown legível e auditável no Git é o dado definitivo, e qualquer banco (SQLite FTS5 ou vetorial) deve ser apenas um **índice derivado e descartável**.
- **Realidade de latência e peso:** em vaults pequenos/médios (`< 80–100 notas`), embeddings locais adicionam **50–200 ms por busca** (além de **1–4 s de cold start** e **~200 MB de RAM** com ONNX), deixando o servidor *mais pesado e mais lento*, enquanto o v2 inicia em `< 40 ms` usando `~20 MB de RAM` e zero dependências.

### 3. Matriz de Escala e Gatilhos Objetivos para Evolução

Em vez de adicionar complexidade prematura, o projeto define **3 níveis claros de evolução** com gatilhos mensuráveis:

| Nível / Arquitetura | Velocidade (Vault Grande em Nuvem) | Assertividade (Recall) | Peso & Dependências | Quando adotar |
| :--- | :--- | :--- | :--- | :--- |
| **Nível 1 — Atual v2.5** *(Markdown 3 camadas + BM25 + `outline`/`section` + `[[wikilinks]]` + lint de frescor)* | Rápido dentro de 1 projeto; dezenas de ms até ~100–500 notas | **Muito alta** p/ projetos segregados e termos técnicos | **Zero deps** (Node >= 18), boot `< 40 ms`, `~20 MB RAM` | **Padrão (< ~2.000 notas / < 20 MB)** — melhor custo-benefício hoje |
| **Nível 2 — Futuro (Opt-in)** *(Cache incremental `node:sqlite` `FTS5` fora da nuvem)* | **< 10 ms** *(evita I/O repetido em nuvem em escala)* | Alta (adiciona stemming, frases exatas e prefixos FTS5) | **Continua zero deps npm** (nativo Node 22.5+/24), `~25 MB RAM` | **Gatilho 1:** Vault > ~2.000 notas / 20 MB ou `brain_search` > 200 ms |
| **Nível 3 — Planejado v3 (Opt-in)** *(Híbrido `FTS5` + Vetor + RRF via Ollama / ONNX / API)* | **20–150 ms** (limitado pela geração do embedding) | **Máxima (~88%–92%)** com sinônimos e notas PT/EN | Embedder plugável opcional (`AGENTIC_BRAIN_EMBEDDER`) | **Gatilho 2:** > 150–200+ notas com `05-Sessions/` ou `02-Knowledge/` extensos onde sinônimos não casam no BM25 |

> **Dica sem código para máxima precisão desde hoje:** mantenha **3–5 `tags` consistentes** no frontmatter YAML de cada nota, passe `subpath: "01-Projects/<slug>"` nas buscas e rode `brain_index(mode="lint")` periodicamente.

---

## ⚙️ Configuração e Variáveis de Ambiente

| Variável / Argumento | Padrão | Descrição |
| :--- | :--- | :--- |
| `AGENTIC_BRAIN_VAULT` | — | Caminho absoluto do vault Obsidian/Markdown (**1ª prioridade**). |
| Argumento CLI `argv[2]` | — | Caminho posicional opcional: `node src/server.mjs "/caminho/do/vault"` (**2ª prioridade**). |
| `config.json` | — | `vaultPath`, `externalGitDir` e `repos` (slug → repo local) em `%APPDATA%\agentic-brain\` (Windows) ou `$XDG_CONFIG_HOME` / `~/.config/agentic-brain/` (**3ª prioridade**). `AGENTIC_BRAIN_CONFIG` sobrescreve o caminho do arquivo. |
| Fallback | `~/Agentic-Brain` | Usado quando nenhuma das opções acima está definida (**4ª prioridade**). Servidor e hooks compartilham a mesma resolução. |
| `AGENTIC_BRAIN_GIT_DIR` | `~/.agentic-brain-git` | Diretório Git externo usado por `scripts/brain-snapshot.{ps1,sh}` (mantém `.git/` fora do Google Drive / OneDrive). |

## ✨ Novidades da v2.5

- **Config portável + `scripts/setup.mjs`**: resolução unificada `resolveVault()` compartilhada entre servidor e hooks; `node scripts/setup.mjs doctor` diagnostica vault + origem, versão do Node, *double wiring* de MCP, alinhamento do `read-guard`, Git externo e `.git/` em nuvem; `--plan` faz dry-run e `--apply` aplica de forma idempotente com backup.
- **Anti-duplicação (`similar_existing_pages`)**: ao criar uma nota *nova* via `brain_write`, retorna até 3 notas similares (`path`, `title`, `score`) no mesmo projeto ou em `02-Knowledge/`.
- **Frescor e obsolescência de código**: frontmatter `expires_at: YYYY-MM-DD` e `status: stale` geram `expired_notes` / `stale_notes` no `lint` e reduzem o score (`×0.6`) com rótulo `[stale]` / `[expired]` na busca; `source_files` (`path` + `commit`) detecta drift via Git em `code_stale` (repos não resolvíveis vão para `source_unknown`, sem falsos positivos).
- **Hook `SessionStart` condicional**: `templates/hooks/agentic-brain-session-start.cjs` injeta 2–3 linhas com o slug do projeto *somente* quando o `cwd` casa com um projeto ativo em `_INDEX.md` (**0 tokens** nos demais diretórios).
- **3 plugins nativos + instalador universal `--client`**: [`plugins/claude-code/`](../plugins/claude-code/README.md) + marketplace, [`plugins/codex/`](../plugins/codex/README.md) + marketplace, [`plugins/antigravity/`](../plugins/antigravity/README.md), sincronizados via `scripts/render-plugins.mjs --check`, além de `scripts/setup.mjs setup --client <nome>` para 10 clientes MCP — mantendo o schema intacto (**4 tools, 2.668 chars / ~667 tokens**).

---

## 🔒 Arquitetura e Segurança

- **Confinamento estrito ao vault:** `safeResolve()` normaliza `/` e `\`, bloqueia path traversal (`..`), escapes de drive/UNC, null bytes e valida symlinks/NTFS junctions via `fs.realpathSync()` (inclusive symlinks quebrados).
- **Bloqueio de segredos em 12 regras:** barra chaves privadas PEM, tokens OpenAI/Anthropic/GitHub/AWS/Google/Slack/Stripe/Supabase, JWTs de 3 partes, URLs de banco com senha embutida e atribuições sensíveis `.env`/YAML/JSON — permitindo prosa Markdown legítima (`## Secret: Architecture`) e placeholders (`<YOUR_KEY>`, `changeme`, `${TOKEN}`).
- **Escrita segura multi-agente:** escrita atômica `.tmp` → `renameSync` (com retries para locks do Windows/Google Drive) + `expected_hash` + `patch` não ambíguo com preservação LF/CRLF.
- **Versionamento Git seguro em nuvem:** scripts `scripts/brain-snapshot.ps1` e `scripts/brain-snapshot.sh` usando `--git-dir` externo + `--work-tree` com trava de segurança caso exista `.git/` dentro da pasta sincronizada.

---

## 📚 Documentação Completa

- 🇺🇸 **[README principal em Inglês (`README.md`)](../README.md)**
- 🧩 **[Plugins Nativos e Setup Universal (`plugins/README.md`)](../plugins/README.md)** — Plugins para Claude Code, Codex e Antigravity + instalador `setup.mjs --client` para todos os clientes MCP.
- 📘 **[Guia de Instalação (`docs/INSTALLATION.md`)](INSTALLATION.md)** — Setup copiável para todos os 12 clientes + Orca (Global vs Por Bot, skill e automação semanal).
- 🛠️ **[Exemplos de Uso (`docs/USAGE_EXAMPLES.md`)](USAGE_EXAMPLES.md)** — 8 fluxos completos (prompt → chamada MCP → resposta esperada).
- 📊 **[Benchmarks & Economia de Tokens (`docs/BENCHMARKS.md`)](BENCHMARKS.md)** — Tabelas detalhadas, desduplicação no Orca e projeção mensal.
- 🏗️ **[Arquitetura Técnica (`docs/ARCHITECTURE.md`)](ARCHITECTURE.md)** — Design modular (`src/server.mjs` + `src/lib/*`), protocolo MCP 2025-11-25, segurança e Git externo.

---

## 🧪 Testes e Desenvolvimento

```bash
# Rodar a suíte completa (usa vaults temporários isolados, nunca altera seu vault real)
npm test

# Diagnosticar ambiente local, resolução do vault, hooks e double-wiring (somente leitura)
node scripts/setup.mjs doctor

# Pré-visualizar configuração portável ou configurar qualquer cliente MCP (use --apply para gravar)
node scripts/setup.mjs --plan
node scripts/setup.mjs setup --client cursor --vault ~/Agentic-Brain --plan

# Verificar se os 3 plugins e os catálogos de marketplace estão sincronizados
npm run check-plugins

# Criar um vault novo
node scripts/init-vault.mjs ~/Agentic-Brain

# Snapshot Git externo (Windows PowerShell / Linux e macOS Bash)
./scripts/brain-snapshot.ps1 status
./scripts/brain-snapshot.sh status
```

---

## 📄 Licença

Distribuído sob a **[Licença MIT](../LICENSE)**.
