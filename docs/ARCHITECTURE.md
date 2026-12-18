# 🏗️ Arquitetura Técnica — Agent-Brain v2.5

Este documento descreve a arquitetura interna do servidor MCP **Agent-Brain v2**, suas decisões de protocolo, algoritmos de leitura/busca/auditoria, garantias de segurança, escrita atômica e estratégia de versionamento para vaults locais e em nuvem.

---

## 1. Visão Geral & Arquitetura Modular

O Agent-Brain v2 foi projetado com **zero dependências externas**, utilizando exclusivamente módulos nativos do **Node.js >= 18** (`node:fs`, `node:path`, `node:crypto`, `node:readline`). Isso garante:
- **Startup instantâneo** (sem resolução de árvore `node_modules`).
- **Superfície mínima de supply-chain** (nenhum pacote de terceiros em runtime).
- **Portabilidade total** em Windows (CRLF, barras invertidas, NTFS junctions, locks de sincronização em nuvem), macOS e Linux.

### Estrutura de Módulos

```text
agent-brain/
├── src/
│   ├── server.mjs          # Transporte JSON-RPC 2.0 (stdio), handshake MCP e roteador das 4 tools
│   └── lib/
│       ├── vault.mjs       # Núcleo: safeResolve, shortHash, walkVaultFiles, YAML frontmatter, wikilinks e backlinks
│       ├── resolve-vault.cjs # resolveVault(): env > CLI > config.json > ~/Agentic-Brain (bloco copiado nos hooks; testes garantem sincronia)
│       ├── codestale.mjs   # Parser da tabela do _INDEX.md + detector code_stale/unknown via git (execFileSync, timeout curto)
│       ├── lint.mjs        # Handler brain_index (leitura de _INDEX.md, listagem e lint em passagem única O(N))
│       ├── reader.mjs      # Handler brain_read (bootstrap L1, outline, section, lines, max_chars e with_links)
│       ├── search.mjs      # Handler brain_search (BM25 + bônus por campo, tag lookup e regex multilinha)
│       └── writer.mjs      # Handler brain_write (12 regras de segredos, expected_hash, patch LF/CRLF, escrita atômica)
├── scripts/
│   ├── init-vault.mjs      # Inicializador idempotente de vault em 3 camadas
│   ├── setup.mjs           # doctor + setup (--plan / --apply com backup) para config.json e --client (10 clientes MCP)
│   ├── render-plugins.mjs  # Gerador/verificador único (--check) dos 3 plugins nativos e catálogos de marketplace
│   ├── brain-snapshot.ps1  # Snapshots via Git externo (Windows / PowerShell)
│   └── brain-snapshot.sh   # Snapshots via Git externo (Linux / macOS)
├── .claude-plugin/         # Catálogo marketplace Claude Code (marketplace.json)
├── .agents/plugins/        # Catálogo marketplace OpenAI Codex (marketplace.json)
├── plugins/                # Plugins nativos finos (claude-code/, codex/, antigravity/) gerados de fonte única
├── templates/              # Templates do vault, rules, skill e hooks (read-guard, SessionStart, PreCompact)
└── tests/                  # Suíte de testes automatizados (node:test)
```

### Fluxo de Dados Interno

```mermaid
flowchart TD
    C["Cliente MCP<br/>(Claude, Gemini, Codex, Cursor, Orca, Bridge HTTP)"] <-->|"JSON-RPC 2.0 / stdio<br/>(NDJSON linha a linha)"| S["src/server.mjs<br/>Handshake MCP 2025-11-25 + Roteador"]
    S --> H1["src/lib/lint.mjs<br/>brain_index"]
    S --> H2["src/lib/reader.mjs<br/>brain_read"]
    S --> H3["src/lib/search.mjs<br/>brain_search"]
    S --> H4["src/lib/writer.mjs<br/>brain_write"]
    H1 --> V["src/lib/vault.mjs<br/>safeResolve · shortHash · walkVaultFiles<br/>parseFrontmatter · wikilinks · backlinks"]
    H2 --> V
    H3 --> V
    H4 --> V
    V <--> FS[("Vault Markdown<br/>Local ou Nuvem")]
```

---

## 2. Protocolo MCP `2025-11-25`

O servidor implementa o protocolo **Model Context Protocol** sobre `stdio` (JSON-RPC 2.0 delimitado por quebra de linha via `readline.createInterface` com `crlfDelay: Infinity`).

### Negociação de Versão

Durante `initialize`, o servidor negocia a versão do protocolo suportando:
- `2024-11-05`
- `2025-03-26` *(fallback padrão caso o cliente envie versão desconhecida)*
- `2025-06-18`
- `2025-11-25`

### `ToolAnnotations` e `instructions`

Cada tool declara metadados semânticos da especificação MCP `2025-11-25` para orientar UIs e políticas de aprovação automática dos clientes:

| Categoria | Tools | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Leitura (`READ_ANNOTATIONS`)** | `brain_index`, `brain_read`, `brain_search` | `true` | `false` | `true` | `false` |
| **Escrita (`WRITE_ANNOTATIONS`)** | `brain_write` | `false` | `false` | `false` | `false` |

No retorno de `initialize`, o servidor também envia um campo `instructions` ultra-compacto (**245 caracteres / ~62 tokens**) ensinando o fluxo em 3 camadas diretamente ao modelo, mantendo os schemas das 4 tools em apenas **2.668 caracteres (~667 tokens)**.

### Imunidade ao Bug `roots/list`

Servidores genéricos de filesystem frequentemente falham ou desperdiçam turnos ao consultar `roots/list` em clientes MCP que não implementam `roots` ou que enviam notificações `notifications/roots/list_changed` fora de ordem.

O Agent-Brain é **completamente imune a `roots/list`** por construção:
1. A raiz do vault é resolvida deterministicamente na inicialização via `AGENTIC_BRAIN_VAULT` (ou `process.argv[2]`).
2. O servidor **nunca solicita `roots/list`** ao cliente.
3. Mensagens JSON-RPC sem `id` (notificações como `notifications/initialized` e `notifications/roots/list_changed`) são silenciosamente ignoradas conforme a especificação JSON-RPC 2.0.

### Semântica de Erros

- Erros de protocolo/transporte retornam `error` JSON-RPC padrão (`-32700` Parse Error, `-32600` Invalid Request, `-32601` Method Not Found, `-32603` Internal Error).
- Erros operacionais de tools (arquivo inexistente, `Hash mismatch`, segredo bloqueado, tentativa de path traversal) retornam `result: { content: [{ type: "text", text: "Error: ..." }], isError: true }`, permitindo ao agente se recuperar de forma controlada.

---

## 3. Progressive Disclosure em 3 Camadas

A arquitetura de dados do vault e os algoritmos das tools trabalham juntos para minimizar o consumo de tokens sem sacrificar profundidade:

| Camada | Arquivos | Orçamento de Linhas | Tool Principal |
| :---: | :--- | :---: | :--- |
| **L0** | `_INDEX.md` + auditoria global | Compacto | `brain_index` (`index` / `lint`) |
| **L1** | `00-MOC.md` + `01-Active-Context.md` | ≤ 60 / ≤ 100 linhas | `brain_read(bootstrap_project)` |
| **L2** | `02-Architecture.md`, `03-Decisions.md`, `04-Progress.md`, `05-Sessions/`, `02-Knowledge/` | `02-Architecture.md` ≤ 150 linhas | `brain_search` + `brain_read` (`outline`, `section`, `start_line`/`end_line`, `[[wikilinks]]`) |

### Leitura Econômica (`src/lib/reader.mjs`)

- **Orçamento `max_chars`:** limitado entre `500` e `60.000` caracteres (padrão `12.000`). Quando excedido, o truncamento ocorre sempre em **fronteira de linha**, reservando espaço para uma nota informativa com a contagem de linhas restantes e instruindo o uso de `outline=true`, `section` ou `start_line`/`end_line`.
- **`outline=true`:** isento de truncamento por `max_chars`, analisa headings Markdown (`#` a `######`) pulando corretamente o frontmatter YAML e blocos de código delimitados por `` ``` `` ou `~~~`.
- **`section`:** busca case-insensitive (primeiro por título exato, depois por substring) e extrai desde o heading encontrado até a linha imediatamente anterior ao próximo heading de nível igual ou superior.
- **`with_links=true`:** anexa o bloco `--- Links ---` (`Outgoing` + `Backlinks`), preservando o bloco de links mesmo quando o corpo da nota precisa ser truncado pelo orçamento `max_chars`.

### Busca Ranqueada BM25 (`src/lib/search.mjs`)

- **Detecção automática de modo:** distingue automaticamente queries tokenizadas de **regex explícitas** (`|`, `^`, `$`, `\d`/`\w`/`\s`/`\b`, `.*`, `[...]`, `(...)`, `{n,m}`), removendo antes trechos `[[wikilink]]` para que buscas literais por wikilinks não disparem o modo regex acidentalmente.
- **Scoring BM25 + bônus por campo:** usa parâmetros clássicos $k_1 = 1.5$ e $b = 0.75$ somados a bônus por relevância estrutural:
  - Título / caminho do arquivo: **`+3.0`**
  - Tags do frontmatter: **`+2.5`**
  - Headings Markdown: **`+2.0`**
  - Corpo do documento: **`+1.0`**
- **Seleção intra-arquivo e snippets:** ranqueia as melhores linhas dentro de cada arquivo (até `max_per_file`, padrão 3, máx. 10; limite global `max_matches`, padrão 30, máx. 100) e recorta snippets de até 200 caracteres centrados no primeiro match encontrado.
- **Modo `tag`:** permite listar notas apenas por tag de frontmatter (ordenadas por data `updated` descendente) ou combinar `tag` + `query`.

### Auditoria $O(N)$ em Passagem Única (`src/lib/lint.mjs`)

`brain_index(mode="lint")` executa **uma única varredura** `walkVaultFiles` sobre o vault e, durante um único loop sobre os arquivos Markdown ativos (ignorando `03-Archive/` e templates em `00-System/Templates/`), acumula simultaneamente:
1. **`line_budgets`**: `00-MOC.md` ≤ 60, `01-Active-Context.md` ≤ 100, `02-Architecture.md` ≤ 150.
2. **`broken_links`**: wikilinks que não resolvem para nenhum arquivo no vault (ignorando blocos de código e inline code).
3. **`unindexed_projects`**: diretórios em `01-Projects/<slug>` ausentes em `_INDEX.md`.
4. **`missing_frontmatter`**: notas ativas sem bloco YAML frontmatter inicial.
5. **`stale_projects`**: `01-Active-Context.md` com `status: active` e `updated` superior a 30 dias.
6. **`orphan_notes`**: notas em `01-Projects/` ou `02-Knowledge/` sem nenhum backlink de entrada (excluindo `00-MOC.md`, `_README.md` e `Preferences.md`), computadas via mapa `backlinkCounts` preenchido na mesma passagem $O(N)$.

### Novidades v2.5 (sem novas tools; schema MCP inalterado: 2668 chars)
- **Resolução de vault**: `env AGENTIC_BRAIN_VAULT` > `argv[2]` > `config.json` (`vaultPath`, `externalGitDir`, `repos`) > `~/Agentic-Brain`. Hooks são instalados isolados, então carregam uma cópia do bloco `resolveVault` (entre marcadores `BEGIN/END`), validada byte a byte por teste — evita *fail-open* quando o vault vem do `config.json`.
- **`similar_existing_pages`** (`writer.mjs` → `findSimilarPages` em `search.mjs`): só em arquivo novo; BM25 leve no escopo `01-Projects/<slug>/` ou `02-Knowledge/`; até 3 itens, omitido sem relevância.
- **Frescor**: `expires_at`/`status: stale` → lint (`expired_notes`, `stale_notes`) e penalização ×0.6 + sufixo na busca. `source_files` (lista de `path`+`commit`, parser zero-deps) → `code_stale` apenas no lint: `git log -1 --format=%H -- <path>` + `merge-base --is-ancestor`; qualquer incerteza (repo/git/commit/caminho ausente, timeout) vira `source_unknown`.
- **SessionStart condicional**: compara cwd (normalizado \ vs /, case-insensitive em caminhos Windows) com *Caminho Local* dos projetos ativos; sem match, nenhuma saída.
- **Fora de escopo (adiado)**: `node:sqlite`/FTS5, `trust_class`, hook `Stop`, gerador multi-plugin.

---

## 4. Segurança em Profundidade (Defense in Depth)

### 4.1 Confinamento de Caminhos (`safeResolve` em `src/lib/vault.mjs`)

Toda leitura, listagem, busca ou escrita passa obrigatoriamente por `safeResolve(vaultRoot, rel)`:

1. **Validação sintática:** rejeita bytes nulos (`\0`), especificadores de drive Windows (`C:...`), e caminhos UNC/rede (`\\...` ou `//...`).
2. **Normalização lexical:** converte `\` em `/`, remove barras iniciais redundantes e verifica `isOutsideRoot(root, full)` via `path.relative`.
3. **Proteção contra Symlinks e NTFS Junctions:** resolve `realRoot = fs.realpathSync(root)` e caminha pelo alvo (ou pelo ancestral existente mais próximo quando o arquivo ainda será criado) com `fs.lstatSync` + `fs.realpathSync`. Para symlinks quebrados, valida o destino via `fs.readlinkSync`. Qualquer escape para fora de `realRoot` lança erro imediato.
4. **Diretórios ignorados:** `.obsidian`, `.git` e `node_modules` são bloqueados em `walkVaultFiles`, listagens de subpastas e `lint`.

### 4.2 Bloqueio Automático de Segredos (12 Regras em `src/lib/writer.mjs`)

Antes de gravar qualquer arquivo, `handleWrite` executa `detectSecret()` **duas vezes**:
1. Sobre o `content` recebido na chamada; e
2. Sobre o **conteúdo final combinado** (`nextContent`), impedindo que um segredo seja montado em pedaços usando `append` ou `patch`.

| # | Regra (`SECRET_PATTERNS`) | O que detecta |
| :-: | :--- | :--- |
| 1 | `pem_private_key` | Cabeçalhos PEM de chaves privadas (`-----BEGIN ... PRIVATE KEY-----`) |
| 2 | `openai_anthropic_key` | Chaves de API com prefixo padrão de provedores LLM (`sk-...` com 20+ chars) |
| 3 | `context7_key` | Chaves Context7 (`ctx7sk-...`) |
| 4 | `github_token` | Tokens pessoais/OAuth do GitHub (`ghp_...`, `gho_...`, `github_pat_...`) |
| 5 | `aws_access_key` | Access Key IDs da AWS (`AKIA` + 16 caracteres alfanuméricos maiúsculos) |
| 6 | `google_api_key` | Google API Keys (`AIza` + 35 caracteres) |
| 7 | `slack_token` | Tokens Slack (`xoxb-`, `xoxa-`, `xoxp-`, `xoxr-`, `xoxs-`) |
| 8 | `stripe_live_key` | Chaves de produção Stripe (`sk_live_...`, `rk_live_...`) |
| 9 | `supabase_token` | Tokens de acesso Supabase (`sbp_...`) |
| 10 | `jwt_token` | Tokens JWT completos com 3 segmentos Base64URL (`eyJ...`) |
| 11 | `connection_string_password` | Strings de conexão com senha embutida (`postgres`, `postgresql`, `mysql`, `mongodb`, `mongodb+srv`, `redis`, `amqp`) |
| 12 | `env_secret_assignment` | Atribuições `=` ou `:` para chaves contendo `PASSWORD`, `PASSWD`, `SECRET`, `API_KEY`, `ACCESS_KEY`, `PRIVATE_KEY`, `AUTH_TOKEN`, `BEARER_TOKEN` com valor ≥ 8 chars |

#### Isenção de Placeholders e Anti-Falso-Positivo

Para permitir documentação segura de variáveis de ambiente sem falsos positivos:
- A regra `env_secret_assignment` ignora valores que correspondam a placeholders seguros: `<...>`, `${...}`, `your_`, `changeme`, `example`, `placeholder`, `xxxx` e `redacted`.
- Para pares `chave: valor` sem aspas em texto/YAML, a heurística `looksLikeUnquotedColonSecret` exige entropia típica de segredo (presença de dígitos/símbolos ou ≥ 16 caracteres com ≥ 3 transições de caixa), evitando bloquear frases normais em Markdown como `Nota sobre password: documentado no módulo de login`.

---

## 5. Escrita Atômica, LF/CRLF e Concorrência Otimista

### Concorrência Otimista (`shortHash` + `expected_hash`)

- Toda leitura (`brain_index`, `brain_read`) e toda escrita (`brain_write`) retorna `hash:<8chars>` — os primeiros 8 dígitos hexadecimais minúsculos do **SHA-256** do conteúdo UTF-8 do arquivo.
- Quando o chamador passa `expected_hash` em `brain_write`, o servidor compara o hash esperado com o hash real no disco imediatamente antes da mutação. Em caso de divergência, aborta sem modificar o arquivo (`Hash mismatch... Re-read the file before writing.`).

### Modo `patch` Seguro e Compatibilidade LF/CRLF

- Exige que `target` ocorra **exatamente 1 vez** no arquivo (0 ocorrências = não encontrado; >1 ocorrências = erro de ambiguidade pedindo mais contexto).
- Se o arquivo no disco usa finais de linha Windows (`\r\n`) e o chamador envia `target` ou `content` em LF (`\n`), o `writer.mjs` converte automaticamente os trechos para `\r\n`, preservando o estilo original do arquivo sem quebrar patches.
- `touch_updated=true` atualiza (ou insere) `updated: YYYY-MM-DD` no frontmatter YAML preservando BOM (`\uFEFF`) e o separador de linha original (`\r\n` ou `\n`).

### Escrita Atômica Resiliente a Locks (`atomicWriteFileSync`)

```text
1. Cria diretório pai se necessário (mkdirSync recursive)
2. Grava conteúdo completo em `.tmp-<pid>-<timestamp>-<4bytes-hex>` no mesmo diretório
3. Executa `fs.renameSync(tmpPath, fullPath)` com até 4 retries e backoff síncrono
   (`Atomics.wait`: 25 ms, 50 ms, 75 ms, 100 ms) para erros transitórios EPERM/EBUSY/EACCES
4. Se o lock do Windows/Google Drive/OneDrive persistir após os retries,
   executa fallback controlado via `fs.writeFileSync(fullPath, content, "utf8")`
5. No bloco `finally`, remove o arquivo `.tmp-*` caso não tenha sido renomeado
```

---

## 6. Versionamento: Git Local vs Git Externo (`--git-dir` + `--work-tree`)

| Cenário do Vault | Estratégia Recomendada | Por quê? |
| :--- | :--- | :--- |
| **Vault 100% local** (`~/Agentic-Brain`) | **Git local convencional** (`.git/` dentro do vault) ou Git externo | Sem sync engine de nuvem competindo pelos arquivos internos do Git. |
| **Vault sincronizado em nuvem** (Google Drive, OneDrive, iCloud, Dropbox) | **Git externo obrigatório** (`--git-dir` fora da nuvem + `--work-tree` no vault) | Evita corrupção de packs/index/HEAD do Git causada por sincronização assíncrona em nuvem. |

```mermaid
flowchart LR
    G["Diretório Git Externo (Disco Local)<br/>~/.agentic-brain-git<br/>(--git-dir)"] -.->|"git status / diff / commit / log<br/>via brain-snapshot.ps1 / .sh"| V["Work-Tree do Vault (Nuvem ou Local)<br/>~/Agentic-Brain<br/>(--work-tree · SEM pasta .git/)"]
```

Os scripts `scripts/brain-snapshot.ps1` (Windows) e `scripts/brain-snapshot.sh` (Linux/macOS) automatizam `status`, `diff`, `log` e `commit` com uma trava **`SAFETY STOP`** que aborta a execução imediatamente se uma pasta `.git` for detectada dentro do work-tree sincronizado.
