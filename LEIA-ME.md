# Ethos Connect

WhatsApp, WhatsApp Business e outros serviços em um só lugar (Tauri 2 + WebView2).

Código reconstruído em 09/11/2026 a partir do executável da versão 0.2.1 (o original se perdeu).

## Gerar uma versão nova (sem instalar nada no PC)
1. Aumente a versão em `package.json`, `src-tauri/Cargo.toml` e `src-tauri/tauri.conf.json` e suba no GitHub.
2. No GitHub: aba **Actions** > **Gerar instalador** > **Run workflow**. Leva uns 20 minutos.
3. Em **Releases** aparece um rascunho com o instalador e o `latest.json`. Confira e publique.

A chave de assinatura fica no segredo `TAURI_SIGNING_PRIVATE_KEY` do repositório
(Settings > Secrets and variables > Actions). Guarde também uma cópia fora do GitHub:
sem ela, quem já tem o app não recebe atualizações automáticas.

## Rodar e compilar no próprio PC
- Requisitos: Node, Rust (rustup) e Visual Studio Build Tools com C++.
- Testar sem mexer nos logins reais:
  `npx tauri dev --config '{"identifier":"br.com.ethosdigital.connect.teste"}'`
- Instalador: defina `TAURI_SIGNING_PRIVATE_KEY` com o caminho de `%USERPROFILE%\.tauri\ethos-connect.key` e rode `npx tauri build`.

## Importante
- A chave `ethos-connect.key` assina as atualizações. Guarde uma cópia fora deste PC e nunca a suba no Git.
- `src-tauri/patches/tauri-runtime-wry`: modificação que transforma `webview2-perfil=<nome>` em perfil do WebView2 (um login por serviço).
