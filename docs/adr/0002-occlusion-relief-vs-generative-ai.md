# ADR-0002: Relief Parallax com Buffer de Fundo Prioritário vs. IA Generativa de Vídeo

## Status
Aceito (2026-12-04)

## Contexto
O requisito central do produto é replicar a estética 2.5D de videoclipe preservando os sujeitos e detalhes da fotografia original intactos (sem alterações em rostos, joias, roupas ou textos).

## Decisão
Substituir modelos generativos Image-to-Video por **Relief Parallax Ray-Marching (2.5D)** combinado com:
1. **Filtro Bilateral Conjunto** no mapa de profundidade guiado pela luminância da imagem original para alinhar bordas com precisão sub-objeto.
2. **Buffer de Extensão de Fundo Prioritário (`backgroundFillRGBA`)**: ao detectar degraus agudos de profundidade (oclusões entre primeiro plano e fundo), propaga apenas pixels de menor profundidade sob a silhueta, mantendo a textura da imagem original (`originalRGBA`) 100% preservada.

## Consequências
- Preservação fiel dos pixels da imagem original nos planos visíveis.
- Zero custo por geração e execução determinística em milissegundos por frame.
- Artefatos extremos de ângulos laterais severos são mitigados pelo invariante de *overscan* e amplitude máxima segura (`depthIntensity` limitada).
