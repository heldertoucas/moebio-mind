# Moebio Mind

Visualizador interativo 3D de espaço semântico (PCA 3D) e árvore probabilística de modelos de linguagem, adaptado para Português Europeu (`pt-PT`) como aplicação estática 100% client-side.

## Visão Geral

O **Moebio Mind** projeta embeddings de 1536 dimensões de continuações de texto num cubo tridimensional interativo ($s^2_3$) sincronizado com uma árvore probabilística de tokens. Inclui um painel didático colapsável (atalho `D`) com:

- **Inspeção em tempo real** da frase acumulada, token selecionado, probabilidade condicional estimada e coordenadas PCA 3D.
- **Seletor de prompts multilingues** (incluindo os datasets em Português Europeu `"Inteligência é "` e prompts originais em Inglês e Francês).
- **Controlo de Temperatura (`0.0` a `1.6`)** com slider contínuo, predefinições rápidas (`T = 0.0`, `T = 0.7`, `T = 1.6`) e leitura comparativa ao vivo do modo de dispersão (**Determinista**, **Equilibrado**, **Criativo**).

## Estrutura Principal

- `index.html` — Ponto de entrada da aplicação e HUD didático interativo.
- `mind/` — Módulos de construção da árvore (`Build.js`), cálculo de PCA (`Process.js`), renderização 3D (`Draw.js`) e ciclo principal (`Main.js`).
- `data/` — Datasets JSON em UTF-8 (`inteligencia_e.json`, `intelligence_is.json`, etc.) e corpus determinístico de sementes v2 (`seed_leaves_pt_v2.json`).
- `generate_dataset_pt.js` — Gerador determinístico v2 com fecho estrito de prefixos e dispersão ortogonal 3D pelos 4 pilares ontológicos (*Biológico*, *Computacional*, *Social*, *Filosófico*).
- `tests/verify_topology.mjs` — Suite nativa de testes (`node:test`) sem dependências externas.

## Execução Local (Servidor Estático)

A aplicação não requer passo de build nem backend dinâmico. Sirva a raiz do repositório com qualquer servidor HTTP estático:

```bash
python3 -m http.server 8080
```

Depois abra `http://localhost:8080` no browser.

## Regeneração e Validação do Dataset PT v2

O script `generate_dataset_pt.js` lê por omissão `data/seed_leaves_pt_v2.json` (272 folhas calibradas em Português Europeu distribuídas pelos 4 pilares ontológicos):

```bash
# Modo de verificação determinística (não sobrescreve ficheiros versionados)
node generate_dataset_pt.js --check

# Escrever explicitamente o dataset regenerado em data/inteligencia_e.json
node generate_dataset_pt.js --write
```

## Testes de Topologia e Amostragem por Temperatura

Execute a suite de verificação nativa (Node.js ≥ 18, zero dependências `npm`):

```bash
node --test tests/verify_topology.mjs
```

A suite valida:
1. Integridade do esquema JSON, codificação UTF-8, embeddings de 1536 dimensões e raiz `"Inteligência"` em `data/inteligencia_e.json`.
2. Dispersão não vazia pelos 4 pilares ontológicos e limites de dominância do tronco principal (tanto no dataset versionado como na copa determinística v2).
3. Simulação de amostragem *softmax* por temperatura (`T = 0.0`, `T = 0.7`, `T = 1.6`), comprovando aumento estrito da entropia de Shannon e da diversidade de trajetórias únicas entre `T = 0.0` e `T = 1.6`.
