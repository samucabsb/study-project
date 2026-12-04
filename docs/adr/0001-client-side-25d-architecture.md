# ADR-0001: Arquitetura 100% Client-Side Stateless (WebGPU/WASM + WebGL2 + WebCodecs) vs. Backend GPU / Kubernetes

## Status
Aceito (2026-12-04)

## Contexto
O Parallax Studio precisa rodar em qualquer computador (Windows, macOS ou Linux) sem depender de GPUs de nuvem pagas, mantendo custo operacional R$ 0,00 por vídeo gerado e privacidade total das fotos enviadas.

## Decisão
Adotar execução **100% client-side** em navegador moderno:
- Estimação de profundidade local via Web Worker (`@huggingface/transformers` + `onnx-community/depth-anything-v2-small`, WebGPU com fallback automático para WASM).
- Renderização 2.5D e pós-produção determinística em WebGL2 multi-pass.
- Encoding determinístico de MP4 H.264 via WebCodecs (`mediabunny`, fallback `MediaRecorder`).
- Distribuição via SPA estático (GitHub Pages / CDN) e container Docker único (`nginx-unprivileged` rootless).

## Alternativas Rejeitadas
- **Kubernetes + Workers Python/CUDA:** Over-engineering para o estágio atual (Pillar 1 — Ponytail / YAGNI), introduzindo custo fixo elevado de GPU em nuvem sem necessidade real.
- **APIs pagas por requisição (Replicate / fal.ai):** Geram custo recorrente e exigem upload de imagens para terceiros.

## Consequências
- Zero custo variável por vídeo e escala horizontal natural no dispositivo do cliente.
- Aplicação nasce stateless (Twelve-Factor), permitindo acoplar no futuro um `DepthEstimatorPort` remoto caso seja necessário um plano SaaS em lote massivo.
- Kubernetes permanece formalmente adiado até existir frota multi-serviço em nuvem.
