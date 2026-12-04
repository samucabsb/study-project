# Parallax Studio — Motor 2.5D Cinematográfico

Crie vídeos curtos **2.5D Depth Parallax** em cima de fotografias estáticas mantendo **100% os sujeitos originais intactos**, com estética inspirada em videoclipes de trap/mixtape (Supernova / *OK, TABOM!*): *Punch Zoom* com *Motion Blur*, *Teal & Orange Split-Tone*, *Z-Blur (DoF)*, *Halation/Bloom*, *Light Leaks* e vinheta de flash.

Roda **direto no navegador** em qualquer sistema operacional (Windows, macOS, Linux) com **custo R\$ 0,00 por vídeo** e privacidade total (nenhuma foto sai da sua máquina).

---

## Arquitetura & Decisões

- **Estimação de Profundidade Local (`Depth Anything V2 Small`):** Web Worker com `@huggingface/transformers`, usando aceleração **WebGPU** e fallback automático para **WASM** em máquinas sem GPU compatível.
- **Preservação do Sujeito + Preenchimento de Oclusão:** Filtro Bilateral Conjunto guiado por luminância + buffer auxiliar de extensão de fundo prioritário (`BilateralOcclusionRefiner`), evitando esticamento de rostos/braços nas bordas durante o parallax.
- **Renderização GPU Determinística (WebGL2 Multi-Pass):** Relief Parallax Ray-Marching (24 passos + refinamento binário), Z-Blur em espiral áurea, Motion Blur acoplado à velocidade da câmera, Halation separável, Split-Toning e Light Leaks procedurais.
- **Exportação H.264 Determinística:** Frame-a-frame via WebCodecs (`mediabunny`), com fallback automático para `MediaRecorder` e exportação em lote `.zip` (`jszip`).
- **Clean / Hexagonal Architecture:** Separação estrita entre `domain/`, `application/`, `infrastructure/` e `presentation/`, validada via ESLint (`no-restricted-imports`), TypeScript strict e contratos Zod (`contracts/presets.v1.json`).

---

## Como rodar em qualquer máquina

### 1. Localmente com Node.js (v20+ / v24)
```bash
npm ci
npm run dev
```
Acesse `http://localhost:5173`.

### 2. Via Docker (Container Rootless Nginx)
```bash
docker build -t parallax-studio:local .
docker run --rm -p 8080:8080 parallax-studio:local
```
Acesse `http://localhost:8080`.

### 3. Deploy Estático Gratuito (GitHub Pages)
O workflow [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) publica automaticamente o bundle estático no **GitHub Pages** a cada `push` na branch `main`.
*(Para ativar na primeira vez no GitHub: **Settings → Pages → Source: GitHub Actions**.)*

---

## Quality Gates & Testes

```bash
npm run check      # Typecheck (tsc --noEmit) + ESLint + Testes Unitários Vitest + Build
npm run test:e2e   # Teste ponta a ponta Playwright (gera e valida container MP4/WebM)
```
