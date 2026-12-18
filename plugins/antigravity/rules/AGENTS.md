# Agentic-Brain (Plugin Rule)

- Follow the 3-layer vault protocol: L0 `brain_index`, L1 `brain_read(bootstrap_project="<slug>")`, L2 `brain_search` + `brain_read(outline/section/lines/[[wikilinks]])`, and persist via `brain_write` (`expected_hash`, `touch_updated`).
- Never use unbounded `read_file` on vault notes > 15 KB (enforced by `agentic-brain-token-guard`).
- Never store secrets in the vault and never create local `agentic-brain/` directories inside project repos.
