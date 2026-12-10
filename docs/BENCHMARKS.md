# 📊 Benchmarks & Economia Real de Tokens — Agent-Brain

Este documento apresenta medições reais coletadas em produção com o **Agent-Brain v2**, comparando o consumo de tokens, o overhead fixo de protocolos MCP e a latência de auditoria contra abordagens tradicionais (exploração fria de repositórios e servidores MCP genéricos de filesystem).

---

## Contexto do Caso Real Medido

Todas as medições abaixo foram obtidas a partir de um **projeto corporativo real multi-repositório (3 repos: .NET 8 + Next.js 14 + Vite/React 19)**:

- **Escopo do projeto:** backend API em **.NET 8**, aplicação web em **Next.js 14** e painel administrativo em **Vite/React 19**.
- **Tamanho do vault medido:** **23 notas Markdown ativas** sincronizadas em nuvem (Google Drive), incluindo um catálogo técnico consolidado em `05-Sessions/` com **43.600 bytes (43.214 caracteres)**.
- **Convenção de estimativa de tokens:** medições diretas em bytes, caracteres e milissegundos foram capturadas diretamente das saídas JSON-RPC do servidor MCP; conversões para tokens usam a razão conservadora de **~4 caracteres por token** para Markdown técnico e JSON Schema.

---

## Tabela 1 — Bootstrap de Sessão (Camada 0 + Camada 1 vs Exploração Fria)

Ao iniciar uma nova sessão em um projeto multi-repositório sem memória estruturada, o agente precisa listar pastas, ler `README.md`, arquivos de solução/dependências (`.csproj`, `package.json`), rotas, variáveis de ambiente e commits recentes nos 3 repositórios antes de conseguir propor a primeira mudança.

Com o Agent-Brain, o agente executa apenas duas chamadas curtas (`brain_index` + `brain_read(bootstrap_project=...)`):

| Etapa / Abordagem | Conteúdo Carregado | Volume Estimado |
| :--- | :--- | :---: |
| **Camada 0 (`brain_index`)** | `_INDEX.md` (tabela de projetos ativos + hash) | **~284 tokens** |
| **Camada 1 (`brain_read(bootstrap_project)`)** | `00-MOC.md` (≤ 60 linhas) + `01-Active-Context.md` (≤ 100 linhas) | **~1.710 tokens** |
| **Total Agent-Brain (L0 + L1)** | **Contexto operacional completo dos 3 repositórios** | **~1.994 tokens** |
| **Baseline — Exploração Fria Multi-Repo** | Varredura de árvore, manifests, configs, arquitetura e git log em 3 repos | **~30.000 – 80.000 tokens** |
| **Economia Real no Arranque** | **Redução de 15× a 40× no contexto inicial** | **-85% a -95%** |

> Além de economizar tokens de entrada, começar em ~2k tokens reduz drasticamente a latência do primeiro turno produtivo e evita poluir a janela de atenção do modelo com arquivos irrelevantes.

---

## Tabela 2 — Leitura Cirúrgica em Nota Grande (43,6 KB)

Catálogos técnicos, mapeamentos de APIs e transcrições de handoff frequentemente ultrapassam dezenas de quilobytes. Em vez de despejar a nota inteira no contexto, o Agent-Brain v2 combina `outline=true` (que retorna apenas a árvore de headings com números de linha, isenta de truncamento) com `section="..."` para extrair somente o trecho relevante.

Medição realizada sobre uma nota técnica real de **43.600 bytes (43.214 caracteres)**:

| Operação | Caracteres Retornados | Tokens Estimados | Redução vs Integral |
| :--- | :---: | :---: | :---: |
| **Leitura integral da nota** | 43.214 chars | ~10.804 tokens | — (baseline) |
| **`brain_read(outline=true)`** | **1.483 chars** | **~371 tokens** | **-96,57% (29,1× menor)** |
| **`brain_read(section="<título>")`** | ~1.200 – 2.400 chars | **~300 – 600 tokens** | **-94% a -97%** |
| **Fluxo combinado (`outline` + 1 `section`)** | ~2.683 – 3.883 chars | **~671 – 971 tokens** | **-91% a -94%** |

Mesmo quando o agente esquece de passar `outline=true` ou `section` em um arquivo enorme, o orçamento padrão **`max_chars=12000`** (~3.000 tokens) aplica truncamento limpo em fronteira de linha e orienta o modelo a continuar com `outline=true`, `section` ou `start_line`/`end_line`.

---

## Tabela 3 — Overhead Fixo do MCP por Turno

Todo servidor MCP injeta suas definições de tools (`tools/list`) e instruções no contexto do modelo em **cada turno da conversa**. Servidores genéricos de filesystem expõem muitas ferramentas granulares com schemas extensos — e ainda sofrem com o protocolo `roots/list` em clientes que não implementam `roots`, desperdiçando turnos extras com erros de acesso.

| Servidor MCP | Tools | Tamanho de Schema / Instruções | Tokens Fixos / Turno | Bug `roots/list` | Redução com Agent-Brain |
| :--- | :---: | :--- | :---: | :---: | :---: |
| `@modelcontextprotocol/server-filesystem` (simples) | 16 | Schemas completos de 16 tools | **~3.510 tokens** | ⚠️ Sim (falha/turnos extras) | — |
| `@modelcontextprotocol/server-filesystem` (duplicado no Orca) | 32 | Schemas carregados em dobro | **~7.020 tokens** | ⚠️ Sim | — |
| **`agent-brain` v2** | **4** | Schemas: **2.668 chars (~667 tokens)**<br/>`instructions`: **245 chars (~62 tokens)** | **~667 tokens** *(~729 c/ instructions)* | ✅ **Imune (0 turnos perdidos)** | **-81% a -90%** |

### Por que isso importa em conversas longas?

O overhead fixo de schema se multiplica pelo número de turnos da sessão:
- Em uma sessão de **30 turnos**, economizar ~2.843 tokens/turno (3.510 → 667) significa **~85.290 tokens economizados** em tráfego de prompt acumulado — sem contar a eliminação de retentativas causadas por `roots/list`.

---

## Tabela 4 — Impacto da Desduplicação no Orca

Em ambientes multi-bot como o **Orca**, um erro comum é registrar o mesmo servidor MCP tanto no arquivo global do agente subjacente (`~/.claude.json`, `~/.gemini/config/mcp_config.json`, `~/.codex/config.toml`) quanto via `orca bot tools`. Isso faz o cliente carregar as mesmas definições de tools duas vezes por turno.

Medição real de desduplicação observada no mesmo ambiente com um servidor MCP adicional (`context7` em modo Eager):

| Configuração no Orca | Overhead por Turno | Redução |
| :--- | :---: | :---: |
| Servidor MCP duplicado (global + `orca bot tools`) — ex.: `context7` Eager | **~2.770 tokens/turno** | — |
| Servidor MCP desduplicado (apenas global) — ex.: `context7` Eager | **~1.385 tokens/turno** | **-50% por turno** |

> **Regra prática:** mantenha o `agent-brain` apenas na configuração global quando todos os bots usam o mesmo vault, reservando `orca bot tools` apenas para bots que precisem de um vault isolado diferente. Consulte a [Seção Orca do Guia de Instalação](INSTALLATION.md#10-orca--instalação-global-vs-por-bot-skills-automação-e-git-externo).

---

## Tabela 5 — Performance do Health-Check (`brain_index(mode="lint")`)

A auditoria de saúde do vault valida 6 categorias simultaneamente (`line_budgets`, `broken_links`, `unindexed_projects`, `missing_frontmatter`, `stale_projects` e `orphan_notes`). Em vaults armazenados em unidades sincronizadas na nuvem (como Google Drive), chamadas redundantes de I/O penalizam fortemente a latência.

Medição no vault real de **23 notas Markdown no Google Drive**:

| Implementação de `mode="lint"` | Complexidade | Latência Medida | Ganho |
| :--- | :---: | :---: | :---: |
| Passagem ingênua (revarre backlinks para cada nota candidata a órfã) | $O(N^2)$ | **~11.000 ms** (~11 s) | — |
| **Passagem única v2** (uma `walkVaultFiles` + mapa acumulado `backlinkCounts`) | **$O(N)$** | **641 ms** (~0,64 s) | **~17× mais rápido (-94%)** |

---

## Projeção Mensal (20 Sessões/Mês em 1 Projeto Multi-Repositório)

Considerando um ritmo realista de **20 sessões/mês** (1 sessão por dia útil) trabalhando em **um único projeto multi-repositório**:

| Componente de Economia | Economia por Sessão | Economia Mensal (20 sessões) |
| :--- | :---: | :---: |
| **Bootstrap de sessão (L0 + L1 vs exploração fria)** | ~28.000 – 78.000 tokens | **~560.000 – 1.560.000 tokens** *(~600k – 1,5M)* |
| **Leituras cirúrgicas (`outline` + `section`, ~2 notas grandes/sessão)** | ~18.000 – 20.000 tokens | **~360.000 – 400.000 tokens** |
| **Redução de overhead fixo de schema MCP (25 turnos/sessão vs `server-filesystem`)** | ~71.000 tokens acumulados | **~1.420.000 tokens** *(com cache parcial)* |

### Resumo do Impacto Prático

- **~600 mil a 1,5 milhão de tokens economizados por mês apenas no bootstrap** de um único projeto multi-repositório (escala linearmente conforme você alterna entre 3, 5 ou 10 projetos no mesmo vault).
- **Menos compactações forçadas de contexto:** iniciar cada sessão com ~2k tokens em vez de 30k–80k preserva a janela de contexto para código, testes e raciocínio arquitetural.
- **Respostas mais precisas:** menos ruído irrelevante no prompt reduz alucinações e mantém o agente focado nas decisões registradas em `03-Decisions.md` e no estado atual de `01-Active-Context.md`.
