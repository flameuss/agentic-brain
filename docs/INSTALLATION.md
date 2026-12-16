# 📘 Guia de Instalação — Agent-Brain

Este guia traz instruções completas e copiáveis para instalar o **Agent-Brain** em vaults locais ou sincronizados em nuvem e conectá-lo aos principais clientes e orquestradores MCP.

> **Nota sobre caminhos:** nos exemplos abaixo, substitua `/caminho/para/agent-brain` (ou `C:\\Users\\<seu-usuario>\\agent-brain`) pelo caminho real onde você clonou o repositório, e `~/Agentic-Brain` (ou `C:\\Users\\<seu-usuario>\\Agentic-Brain`) pelo caminho do seu vault.

---

## Sumário

1. [Pré-requisitos](#1-pré-requisitos)
2. [Criar ou Reutilizar um Vault (+ Múltiplos Vaults)](#2-criar-ou-reutilizar-um-vault--múltiplos-vaults)
3. [Claude Code e Claude Desktop](#3-claude-code-e-claude-desktop)
4. [Gemini CLI](#4-gemini-cli)
5. [Antigravity CLI e Antigravity IDE](#5-antigravity-cli-e-antigravity-ide)
6. [OpenAI Codex CLI](#6-openai-codex-cli)
7. [ChatGPT (Web / Business / Enterprise) via Bridge HTTP/SSE](#7-chatgpt-web--business--enterprise-via-bridge-httpsse)
8. [Grok CLI / Grok Build](#8-grok-cli--grok-build)
9. [Cursor, Windsurf, VS Code e OpenCode](#9-cursor-windsurf-vs-code-e-opencode)
10. [Orca — Instalação Global vs Por Bot, Skills, Automação e Git Externo](#10-orca--instalação-global-vs-por-bot-skills-automação-e-git-externo)
11. [Verificação Rápida (Smoke Test)](#11-verificação-rápida-smoke-test)

---

## 1. Pré-requisitos

- **Node.js >= 18** (`node -v`). O servidor não possui dependências externas — **não é necessário rodar `npm install`**.
- **Obsidian (opcional):** o Agent-Brain lê e escreve arquivos Markdown puros. Ele funciona perfeitamente com o Obsidian **aberto, fechado ou não instalado**.
- **Git (opcional):** recomendado para versionar seu vault (Git normal para vaults locais ou Git externo para vaults em nuvem).

Clone o repositório:

```bash
# Linux / macOS
git clone https://github.com/flameuss/agentic-brain.git ~/agent-brain
```

```powershell
# Windows (PowerShell)
git clone https://github.com/flameuss/agentic-brain.git C:\Users\<seu-usuario>\agent-brain
```

---

## 2. Criar ou Reutilizar um Vault (+ Múltiplos Vaults)

### Criar um novo vault local

**Linux / macOS:**
```bash
node ~/agent-brain/scripts/init-vault.mjs ~/Agentic-Brain
```

**Windows (PowerShell):**
```powershell
node C:\Users\<seu-usuario>\agent-brain\scripts\init-vault.mjs C:\Users\<seu-usuario>\Agentic-Brain
```

O script cria a estrutura completa em 3 camadas (`_INDEX.md`, `00-System/Protocol.md`, `00-System/Templates/`, `01-Projects/`, `02-Knowledge/` e `03-Archive/`) de forma idempotente (sem sobrescrever notas existentes).

### Reutilizar um vault Obsidian existente

Basta apontar `AGENTIC_BRAIN_VAULT` para a pasta do seu vault existente (local, Google Drive, OneDrive, iCloud, Syncthing ou Obsidian Sync). Para aproveitar 100% do protocolo em 3 camadas e do `mode="lint"`, execute `init-vault.mjs` sobre a pasta existente para adicionar `_INDEX.md` e `00-System/` sem afetar suas notas atuais.

### Múltiplos vaults (ex.: Pessoal vs Trabalho)

O caminho do vault é resolvido na seguinte ordem de prioridade:
1. Variável de ambiente `AGENTIC_BRAIN_VAULT`
2. Primeiro argumento posicional CLI (`node src/server.mjs /caminho/do/vault`)

Você pode registrar duas instâncias independentes do mesmo servidor no seu cliente MCP:

```json
{
  "mcpServers": {
    "agent-brain-personal": {
      "command": "node",
      "args": ["/caminho/para/agent-brain/src/server.mjs"],
      "env": {
        "AGENTIC_BRAIN_VAULT": "/caminho/para/Agentic-Brain-Pessoal"
      }
    },
    "agent-brain-work": {
      "command": "node",
      "args": ["/caminho/para/agent-brain/src/server.mjs"],
      "env": {
        "AGENTIC_BRAIN_VAULT": "/caminho/para/Agentic-Brain-Trabalho"
      }
    }
  }
}
```

---

## 3. Claude Code e Claude Desktop

### Claude Code

#### 3.1 Registrar o MCP em `~/.claude.json`

Adicione em `~/.claude.json` (Linux/macOS) ou `C:\Users\<seu-usuario>\.claude.json` (Windows):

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

> **Windows:** use barras duplas `\\` no JSON, por exemplo `"C:\\Users\\<seu-usuario>\\agent-brain\\src\\server.mjs"` e `"C:\\Users\\<seu-usuario>\\Agentic-Brain"`.

#### 3.2 Instruções globais em `~/.claude/CLAUDE.md`

Adicione o bloco abaixo ao seu `~/.claude/CLAUDE.md` para instruir o Claude Code a seguir o fluxo em 3 camadas automaticamente:

```markdown
## Agent-Brain (Segundo Cérebro Multi-Projeto)
- Sempre use o MCP `agent-brain` para carregar, pesquisar e salvar contexto de projetos.
- Siga o fluxo em 3 camadas:
  1. Camada 0: `brain_index` (`_INDEX.md` ou `mode="lint"`).
  2. Camada 1: `brain_read(bootstrap_project="<slug>")` para carregar `00-MOC.md` + `01-Active-Context.md`.
  3. Camada 2 (sob demanda): `brain_search` (BM25 / `tag` / regex) e `brain_read` (`outline=true`, `section`, `start_line`/`end_line`, `[[wikilinks]]`, `with_links=true`).
- Ao persistir com `brain_write`, use `expected_hash` e `touch_updated=true`. Nunca grave segredos, tokens ou valores de `.env`.
- Nunca crie pasta `agentic-brain/` local dentro de repositórios de código.
```

#### 3.3 Hook `PreCompact` em `~/.claude/settings.json`

Antes de o Claude Code compactar a janela de contexto, você pode disparar um lembrete automático para salvar o estado atual em `01-Active-Context.md`:

```json
{
  "hooks": {
    "PreCompact": [
      {
        "matcher": "",
        "hooks": [
          {
            "type": "command",
            "command": "echo \"[Agent-Brain] Compactação iminente: atualize 01-Active-Context.md (<= 100 linhas), 04-Progress.md e _INDEX.md via brain_write antes de encerrar o contexto.\""
          }
        ]
      }
    ]
  }
}
```

#### 3.4 Hook `PreToolUse` (Token Guard para notas > 15 KB)

Para impedir que leituras brutas (`Read`) carreguem notas grandes (> 15 KB) inteiras do vault na janela de contexto, copie `templates/hooks/claude-read-guard.cjs` para `~/.claude/hooks/agentic-brain-read-guard.cjs` e adicione `PreToolUse` em `~/.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Read",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$HOME/.claude/hooks/agentic-brain-read-guard.cjs\"",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

> **Dica:** defina `AGENTIC_BRAIN_VAULT` se a pasta do seu vault não se chamar `Agentic-Brain`; leituras limitadas (`limit <= 150` linhas) continuam permitidas como fallback caso o MCP esteja indisponível.

### Claude Desktop

Edite o arquivo `claude_desktop_config.json`:
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
- **Linux:** `~/.config/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "agent-brain": {
      "command": "node",
      "args": ["C:\\Users\\<seu-usuario>\\agent-brain\\src\\server.mjs"],
      "env": {
        "AGENTIC_BRAIN_VAULT": "C:\\Users\\<seu-usuario>\\Agentic-Brain"
      }
    }
  }
}
```

Reinicie o Claude Desktop após salvar.

---

## 4. Gemini CLI

#### 4.1 Configurar `~/.gemini/settings.json`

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

#### 4.2 Instruções globais em `~/.gemini/GEMINI.md`

```markdown
## Agent-Brain (Segundo Cérebro Multi-Projeto)
- Use exclusivamente o MCP `agent-brain` para ler e atualizar o vault centralizado.
- Fluxo obrigatório em 3 camadas:
  - L0: `brain_index` (descoberta e `mode="lint"`).
  - L1: `brain_read(bootstrap_project="<slug>")`.
  - L2: `brain_search` (BM25/`tag`) + `brain_read` (`outline`, `section`, `[[wikilinks]]`, `with_links`).
- Salve com `brain_write` usando `expected_hash` e `touch_updated=true`. Zero segredos no vault.
```

---

## 5. Antigravity CLI e Antigravity IDE

O ecossistema Antigravity utiliza arquivos `mcp_config.json` separados conforme o ambiente utilizado. Configure o(s) arquivo(s) correspondente(s) ao seu uso:

- **Antigravity CLI (config global):** `~/.gemini/config/mcp_config.json`
- **Antigravity (perfil padrão):** `~/.gemini/antigravity/mcp_config.json`
- **Antigravity IDE:** `~/.gemini/antigravity-ide/mcp_config.json`

*(No Windows, substitua `~` por `C:\Users\<seu-usuario>`.)*

Conteúdo para qualquer um dos arquivos acima:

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

#### 5.2 Hook `PreToolUse` (Token Guard em `~/.gemini/config/hooks.json`)

Copie `templates/hooks/antigravity-read-guard.cjs` para `~/.gemini/config/hooks/agentic-brain-read-guard.cjs` e registre o hook `agentic-brain-token-guard` em `~/.gemini/config/hooks.json`:

```json
{
  "agentic-brain-token-guard": {
    "PreToolUse": [
      {
        "matcher": "read_file|view_file",
        "hooks": [
          {
            "type": "command",
            "command": "node ~/.gemini/config/hooks/agentic-brain-read-guard.cjs",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

> **Contrato Antigravity & Windows (`cmd /c`):**
> - Hooks `PreToolUse` do Antigravity **precisam** retornar `{"decision":"allow"}` ao permitir uma chamada; retornar `{}` faz com que todas as chamadas a `read_file` sejam negadas (`tool call denied by pre-tool hook:`). O template `antigravity-read-guard.cjs` já emite `{"decision":"allow"}` explicitamente.
> - No Windows, o executor roda via `cmd /c`. Evite colocar aspas duplas ao redor do binário e do script ao mesmo tempo (`"\"C:/.../node.exe\" \"C:/.../hook.cjs\""`), pois o `cmd /c` remove as aspas externas. Prefira `"node C:\\Users\\<seu-usuario>\\.gemini\\config\\hooks\\agentic-brain-read-guard.cjs"` (ou o caminho completo sem aspas quando não houver espaços).
> - Defina `AGENTIC_BRAIN_VAULT` no ambiente se a pasta do seu vault não se chamar `Agentic-Brain`. Leituras delimitadas (`StartLine`/`EndLine` com até 150 linhas) e todos os arquivos fora do vault são liberados normalmente.

---

## 6. OpenAI Codex CLI

#### 6.1 Configurar `~/.codex/config.toml`

**Linux / macOS:**
```toml
[mcp_servers.agent-brain]
command = "node"
args = ["/caminho/para/agent-brain/src/server.mjs"]

[mcp_servers.agent-brain.env]
AGENTIC_BRAIN_VAULT = "/caminho/para/Agentic-Brain"
```

**Windows:**
```toml
[mcp_servers.agent-brain]
command = "node"
args = ['C:\Users\<seu-usuario>\agent-brain\src\server.mjs']

[mcp_servers.agent-brain.env]
AGENTIC_BRAIN_VAULT = 'C:\Users\<seu-usuario>\Agentic-Brain'
```

*(Strings literais com aspas simples `'...'` em TOML evitam a necessidade de escapar barras invertidas `\` no Windows.)*

#### 6.2 Instruções globais em `~/.codex/AGENTS.md`

```markdown
## Agent-Brain
- Utilize o MCP `agent-brain` como memória centralizada multi-projeto.
- Siga 3 camadas: `brain_index` -> `brain_read(bootstrap_project="<slug>")` -> `brain_search` / `brain_read(outline/section)` sob demanda.
- Persista alterações com `brain_write` (`expected_hash` + `touch_updated=true`) e nunca grave credenciais ou segredos.
```

---

## 7. ChatGPT (Web / Business / Enterprise) via Bridge HTTP/SSE

### Por que o ChatGPT Web precisa de uma bridge?

O **ChatGPT Web / Business / Enterprise** executa na nuvem da OpenAI e **não consegue iniciar processos locais via `stdio`** na sua máquina. Ele se conecta apenas a servidores MCP remotos via **HTTPS (Streamable HTTP ou SSE)**.

Para conectar seu vault local ao ChatGPT Web, você envolve o processo `stdio` do Agent-Brain em uma bridge local (`supergateway` ou `mcp-proxy`) e publica temporariamente em um túnel HTTPS autenticado.

### Opção A — `supergateway` (Streamable HTTP) + túnel HTTPS

1. Gere uma chave aleatória forte (ex.: `openssl rand -hex 32`) e defina em uma variável de ambiente:

```bash
export AGENTIC_BRAIN_VAULT="$HOME/Agentic-Brain"
export BRIDGE_API_KEY="<SUA_CHAVE_ALEATORIA_FORTE>"

npx -y supergateway \
  --stdio "node $HOME/agent-brain/src/server.mjs" \
  --outputTransport streamableHttp \
  --port 8787 \
  --apiKey "$BRIDGE_API_KEY"
```

*(Caso sua versão do `supergateway` utilize `--header`, passe `--header "Authorization: Bearer $BRIDGE_API_KEY"`.)*

2. Em outro terminal, exponha a porta local `8787` com HTTPS usando **Cloudflare Tunnel** ou **ngrok**:

```bash
# Cloudflare Tunnel (gratuito, sem conta para túnel temporário)
cloudflared tunnel --url http://localhost:8787

# ou ngrok
ngrok http 8787
```

3. No ChatGPT (Settings → Connectors / MCP Servers → Add Custom Connector):
   - **URL:** `https://<seu-subdominio>.trycloudflare.com/mcp` (ou URL do ngrok)
   - **Autenticação:** API Key / Bearer Token usando exatamente o valor de `BRIDGE_API_KEY`

### Opção B — `mcp-proxy` + túnel HTTPS

```bash
export AGENTIC_BRAIN_VAULT="$HOME/Agentic-Brain"
mcp-proxy --port 8787 --pass-environment -- node "$HOME/agent-brain/src/server.mjs"
```

Em seguida, exponha via túnel HTTPS protegido por autenticação na camada de proxy/túnel (ex.: Cloudflare Access ou ngrok OAuth/header auth).

### Cuidados obrigatórios de segurança ao usar túnel HTTPS

- **Nunca exponha o túnel sem autenticação (`--apiKey` / Bearer / Access Policy):** sem chave, qualquer pessoa que descobrir a URL poderá ler e gravar no seu vault.
- **Encerre o túnel ao terminar a sessão:** pare tanto o `supergateway`/`mcp-proxy` quanto o `cloudflared`/`ngrok` assim que concluir o uso no ChatGPT Web.
- **Escopo travado por design:** mesmo via bridge, o servidor `agent-brain` mantém `safeResolve` + verificação de symlinks travados exclusivamente dentro de `AGENTIC_BRAIN_VAULT` e bloqueia gravação de segredos em `brain_write`.

---

## 8. Grok CLI / Grok Build

### Configuração global (`~/.grok/config.toml`)

```toml
[mcp_servers.agent-brain]
command = "node"
args = ["/caminho/para/agent-brain/src/server.mjs"]

[mcp_servers.agent-brain.env]
AGENTIC_BRAIN_VAULT = "/caminho/para/Agentic-Brain"
```

### Configuração por workspace (`.mcp.json`)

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

---

## 9. Cursor, Windsurf, VS Code e OpenCode

### Cursor (`~/.cursor/mcp.json` ou `.cursor/mcp.json`)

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

### Windsurf (`~/.codeium/windsurf/mcp_config.json`)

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

### VS Code — GitHub Copilot (`.vscode/mcp.json`)

```json
{
  "servers": {
    "agent-brain": {
      "type": "stdio",
      "command": "node",
      "args": ["/caminho/para/agent-brain/src/server.mjs"],
      "env": {
        "AGENTIC_BRAIN_VAULT": "/caminho/para/Agentic-Brain"
      }
    }
  }
}
```

### VS Code — Cline / Roo Code (`cline_mcp_settings.json`)

```json
{
  "mcpServers": {
    "agent-brain": {
      "command": "node",
      "args": ["/caminho/para/agent-brain/src/server.mjs"],
      "env": {
        "AGENTIC_BRAIN_VAULT": "/caminho/para/Agentic-Brain"
      },
      "disabled": false
    }
  }
}
```

### OpenCode (`~/.config/opencode/opencode.json`)

```json
{
  "mcp": {
    "agent-brain": {
      "type": "local",
      "command": ["node", "/caminho/para/agent-brain/src/server.mjs"],
      "environment": {
        "AGENTIC_BRAIN_VAULT": "/caminho/para/Agentic-Brain"
      }
    }
  }
}
```

---

## 10. Orca — Instalação Global vs Por Bot, Skills, Automação e Git Externo

O **Orca** orquestra múltiplos bots e workers sobre runtimes de agentes subjacentes (Claude Code, Gemini/Antigravity, Codex, etc.). Escolher corretamente entre configuração global e por bot faz diferença direta no consumo de tokens por turno.

### ⚠️ Regra de Ouro do Orca (Evite Duplicação de Tokens!)

- **Instalação Global (recomendada para 95% dos casos):** se você quer que **todos os seus bots e workers** tenham acesso ao mesmo vault sem desperdiçar tokens, configure o `agent-brain` **apenas no arquivo global do agente subjacente**:
  - `~/.claude.json` (bots Claude)
  - `~/.gemini/config/mcp_config.json` (bots Gemini / Antigravity)
  - `~/.codex/config.toml` (bots Codex)
- **NÃO cadastre o mesmo servidor novamente em `orca bot tools`!** Se o servidor estiver registrado tanto no arquivo global do runtime quanto em `orca bot tools`, o Orca/runtime pode injetar **as definições de schema em duplicidade a cada turno** (dobrando o custo fixo de contexto — veja a medição real de desduplicação em [docs/BENCHMARKS.md](BENCHMARKS.md)).

### Quando usar `orca bot tools add` (Por Bot)

Use `orca bot tools add` **somente** quando um bot específico precisar de:
- um **vault isolado/diferente** do vault global (ex.: bot de um cliente ou equipe apontando para `~/Work-Brain` sob outro nome, como `agent-brain-work`); ou
- acesso ao `agent-brain` em um ambiente onde você **optou por não configurar** o servidor nos arquivos globais do runtime.

Exemplo para um bot isolado com vault dedicado:

```bash
orca bot tools add \
  --bot trabalho \
  --name agent-brain-work \
  --command node \
  --args "/caminho/para/agent-brain/src/server.mjs" \
  --env "AGENTIC_BRAIN_VAULT=/caminho/para/Work-Brain"
```

### Instalar a Skill do Agent-Brain

Para que os bots sigam o protocolo em 3 camadas, os budgets de linha e as regras de compactação sem precisar repetir instruções em cada prompt, copie a skill oficial para a pasta de skills do bot ou workspace:

```bash
# Linux / macOS
mkdir -p ~/.orca/bots/<seu-bot>/.agents/skills/agentic-brain
cp ~/agent-brain/skills/agentic-brain/SKILL.md ~/.orca/bots/<seu-bot>/.agents/skills/agentic-brain/SKILL.md
```

```powershell
# Windows (PowerShell)
New-Item -ItemType Directory -Force "$HOME\.orca\bots\<seu-bot>\.agents\skills\agentic-brain"
Copy-Item "C:\Users\<seu-usuario>\agent-brain\skills\agentic-brain\SKILL.md" `
  "$HOME\.orca\bots\<seu-bot>\.agents\skills\agentic-brain\SKILL.md"
```

### Automação semanal de auditoria (`mode="lint"`)

Crie uma automação semanal no Orca para auditar automaticamente line budgets, wikilinks quebrados, projetos não indexados, frontmatter ausente, projetos parados (>30 dias) e notas órfãs:

```bash
orca automations create \
  --bot <seu-bot> \
  --name "agent-brain-weekly-lint" \
  --trigger weekly \
  --prompt "Execute brain_index(mode='lint') no Agent-Brain. Se houver problemas, resuma por categoria e sugira correções objetivas sem alterar arquivos ainda. Se retornar OK, apenas confirme em uma linha."
```

### Git Externo para Vaults em Nuvem (Google Drive / OneDrive / iCloud)

> **Regra crítica:** **NUNCA** crie uma pasta `.git/` dentro de um vault sincronizado por Google Drive, OneDrive, iCloud ou Dropbox. Os clientes de nuvem podem corromper objetos binários, índices e arquivos `HEAD`/packs durante sincronizações concorrentes.

Para ter histórico completo de commits em vaults na nuvem com 100% de segurança, mantenha o diretório `.git` **fora da nuvem** (ex.: `~/.agentic-brain-git` ou `C:\Users\<seu-usuario>\.agentic-brain-git`) e use os scripts de snapshot com `--git-dir` + `--work-tree`:

#### Inicialização única do Git externo

**Windows (PowerShell):**
```powershell
git init --bare C:\Users\<seu-usuario>\.agentic-brain-git
git --git-dir=C:\Users\<seu-usuario>\.agentic-brain-git config core.bare false
```

**Linux / macOS (Bash):**
```bash
git init --bare ~/.agentic-brain-git
git --git-dir=~/.agentic-brain-git config core.bare false
```

#### Uso diário dos snapshots

**Windows (PowerShell):**
```powershell
$env:AGENTIC_BRAIN_VAULT = "C:\Users\<seu-usuario>\Agentic-Brain"
$env:AGENTIC_BRAIN_GIT_DIR = "C:\Users\<seu-usuario>\.agentic-brain-git"

.\scripts\brain-snapshot.ps1 status
.\scripts\brain-snapshot.ps1 diff
.\scripts\brain-snapshot.ps1 commit "feat: atualiza contexto do projeto meu-saas"
.\scripts\brain-snapshot.ps1 log
```

**Linux / macOS (Bash):**
```bash
export AGENTIC_BRAIN_VAULT="$HOME/Agentic-Brain"
export AGENTIC_BRAIN_GIT_DIR="$HOME/.agentic-brain-git"

./scripts/brain-snapshot.sh status
./scripts/brain-snapshot.sh diff
./scripts/brain-snapshot.sh commit "feat: atualiza contexto do projeto meu-saas"
./scripts/brain-snapshot.sh log
```

*(Os scripts incluem trava `SAFETY STOP`: abortam imediatamente se detectarem uma pasta `.git` dentro do work-tree do vault.)*

---

## 11. Verificação Rápida (Smoke Test)

Teste se o servidor responde corretamente ao handshake MCP `2025-11-25` e lista as 4 tools:

**Linux / macOS:**
```bash
printf '%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"smoke","version":"1.0"}}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
| AGENTIC_BRAIN_VAULT="$HOME/Agentic-Brain" node ~/agent-brain/src/server.mjs
```

**Windows (PowerShell):**
```powershell
$env:AGENTIC_BRAIN_VAULT = "C:\Users\<seu-usuario>\Agentic-Brain"
@(
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"smoke","version":"1.0"}}}'
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'
) | node C:\Users\<seu-usuario>\agent-brain\src\server.mjs
```

Você deverá ver duas linhas JSON-RPC válidas retornando `serverInfo.name: "agentic-brain"`, `instructions` e exatamente as 4 tools: `brain_index`, `brain_read`, `brain_search` e `brain_write`.
