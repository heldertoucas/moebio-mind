/**
 * generate_dataset_pt.js - Gerador Topológico e Semântico v2 para Moebio Mind
 *
 * Integra:
 * 1. Folhas calibradas em Português Europeu distribuídas pelos 4 pilares ontológicos
 *    (Biológico, Computacional, Social, Filosófico) a partir de `data/seed_leaves_pt_v2.json`
 * 2. Fecho Estrito de Prefixos (100% livre de nós órfãos)
 * 3. Embeddings de 1536 dimensões com dispersão ortogonal calibrada para o PCA 3D
 * 4. Modos CLI seguros:
 *    - `node generate_dataset_pt.js --check` (por omissão): valida estrutura determinística
 *      sem sobrescrever datasets versionados
 *    - `node generate_dataset_pt.js --write`: grava o dataset gerado em `data/inteligencia_e.json`
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_SEED_PATH = path.resolve(__dirname, 'data/seed_leaves_pt_v2.json');
const DEFAULT_BASE_EN_PATH = path.resolve(__dirname, 'data/intelligence_is.json');
const DEFAULT_OUTPUT_PATH = path.resolve(__dirname, 'data/inteligencia_e.json');

const REQUIRED_PILLARS = ['biologico', 'computacional', 'social', 'filosofico'];
const MAX_TOP_TRUNK_RATIO = 0.35;
const MAX_JSON_BYTES = 25 * 1024 * 1024;
const LEAF_MIN = 180;
const LEAF_MAX = 280;
const NODE_MIN = 4000;
const NODE_MAX = 5500;

// Polarização ortogonal por quadrante 3D para os 4 pilares ontológicos
const DOMAIN_BIAS = {
  biologico: (j) => Math.round(Math.sin(j * 0.04) * 18 - Math.cos(j * 0.07) * 16),
  computacional: (j) => Math.round(Math.cos(j * 0.08) * -20 + Math.sin(j * 0.03) * 14),
  social: (j) => Math.round(Math.sin(j * 0.05) * 16 + Math.cos(j * 0.02) * 12),
  filosofico: (j) => Math.round(-Math.sin(j * 0.06) * 22 - Math.cos(j * 0.04) * 12)
};

function classifyDomain(text) {
  if (/computacional|algoritm|cibernétic|vetori|redes neuronais|parâmetro|probabilístic|inferência|modelo|otimiz|estocástic|token|embedding|gradiente|bayesiana/i.test(text)) {
    return 'computacional';
  }
  if (/biológic|ecológic|evolu|sináptic|organismo|homeostase|adaptativ|estímulo|fisiológic|plasticidade|sobreviv|habitat|espécie|metabolismo|neurónios/i.test(text)) {
    return 'biologico';
  }
  if (/social|coletiv|colabora|comunica|empatia|cultura|comunidade|sociedade|coopera|interpesso|instituiç|cívic|equipa|partilhad/i.test(text)) {
    return 'social';
  }
  if (/filosófic|moral|étic|consciência|sentido|sabedoria|reflexiv|transcend|discernimento|pondera|humanista|finitude|dignidade|verdade/i.test(text)) {
    return 'filosofico';
  }
  return 'filosofico';
}

function hashToken(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h;
}

function createRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}

function loadSeedCorpus(seedPath = DEFAULT_SEED_PATH) {
  const raw = JSON.parse(fs.readFileSync(seedPath, 'utf8'));

  if (Array.isArray(raw)) {
    return raw.map((text) => ({
      text: String(text).trim(),
      pillar: classifyDomain(String(text))
    }));
  }

  if (raw && typeof raw === 'object' && raw.pillars && typeof raw.pillars === 'object') {
    const entries = [];
    for (const pillar of REQUIRED_PILLARS) {
      const list = raw.pillars[pillar];
      if (!Array.isArray(list)) {
        throw new Error(`Pilar obrigatório ausente ou inválido em ${seedPath}: "${pillar}"`);
      }
      for (const sentence of list) {
        entries.push({ text: String(sentence).trim(), pillar });
      }
    }
    return entries;
  }

  throw new Error(`Formato inválido de seed corpus em ${seedPath}`);
}

function computeBaseEmbedding(baseEnPath = DEFAULT_BASE_EN_PATH) {
  const baseEmbed = new Array(1536).fill(0);
  if (fs.existsSync(baseEnPath)) {
    const enData = JSON.parse(fs.readFileSync(baseEnPath, 'utf8'));
    let validCount = 0;
    enData.slice(0, 50).forEach((d) => {
      if (d.embedding && d.embedding.length === 1536) {
        for (let j = 0; j < 1536; j++) baseEmbed[j] += d.embedding[j];
        validCount++;
      }
    });
    if (validCount > 0) {
      for (let j = 0; j < 1536; j++) baseEmbed[j] = Math.round(baseEmbed[j] / validCount);
      return baseEmbed;
    }
  }
  // Fallback determinístico caso o corpus de referência EN não exista
  const rng = createRng(hashToken('moebio-mind-pt-v2-base'));
  for (let j = 0; j < 1536; j++) baseEmbed[j] = Math.round(rng() * 20);
  return baseEmbed;
}

function generateDataset(options = {}) {
  const seedPath = options.seedPath || DEFAULT_SEED_PATH;
  const baseEnPath = options.baseEnPath || DEFAULT_BASE_EN_PATH;

  const seedEntries = loadSeedCorpus(seedPath);
  const baseEmbed = computeBaseEmbedding(baseEnPath);

  // 1. Fecho Estrito de Prefixos e atribuição de pilar por prefixo
  const prefixSet = new Set();
  const prefixPillarCounts = new Map();

  for (const { text, pillar } of seedEntries) {
    const tokens = text.trim().split(/\s+/);
    for (let i = 1; i <= tokens.length; i++) {
      const sub = tokens.slice(0, i).join(' ');
      prefixSet.add(sub);
      if (!prefixPillarCounts.has(sub)) {
        prefixPillarCounts.set(sub, { biologico: 0, computacional: 0, social: 0, filosofico: 0 });
      }
      if (prefixPillarCounts.get(sub)[pillar] !== undefined) {
        prefixPillarCounts.get(sub)[pillar] += 1;
      }
    }
  }

  // Ordenação determinística por profundidade e ordem lexicográfica UTF-8
  const sortedPrefixes = Array.from(prefixSet).sort((a, b) => {
    const lenA = a.split(' ').length;
    const lenB = b.split(' ').length;
    if (lenA !== lenB) return lenA - lenB;
    return a < b ? -1 : a > b ? 1 : 0;
  });

  // 2. Validar integridade de fecho de prefixos (0 nós órfãos)
  let orphanCount = 0;
  for (const p of sortedPrefixes) {
    const parts = p.split(' ');
    if (parts.length > 1) {
      const parent = parts.slice(0, -1).join(' ');
      if (!prefixSet.has(parent)) orphanCount++;
    }
  }
  if (orphanCount > 0) {
    throw new Error(`Fecho topológico quebrado: ${orphanCount} nós órfãos detetados.`);
  }

  // 3. Síntese determinística de embeddings de 1536 dimensões com dispersão ortogonal 3D
  const embedMap = new Map();
  const resultEntries = [];

  for (const prefix of sortedPrefixes) {
    const words = prefix.split(' ');
    const depth = words.length;

    // Selecionar o pilar dominante para este prefixo (com desempate determinístico)
    const pCounts = prefixPillarCounts.get(prefix);
    let domain = classifyDomain(prefix);
    if (pCounts) {
      let bestPillar = null;
      let bestCount = -1;
      for (const pillar of REQUIRED_PILLARS) {
        if (pCounts[pillar] > bestCount) {
          bestCount = pCounts[pillar];
          bestPillar = pillar;
        }
      }
      if (bestPillar && bestCount > 0) domain = bestPillar;
    }

    const biasFn = DOMAIN_BIAS[domain] || DOMAIN_BIAS.filosofico;
    let currentEmbed;

    if (depth === 1) {
      const rng = createRng(hashToken(words[0]));
      currentEmbed = baseEmbed.map((v) => Math.round(v + rng() * 6));
    } else if (depth === 2) {
      const parentEmbed = embedMap.get(words[0]) || baseEmbed;
      const rng = createRng(hashToken(prefix));
      currentEmbed = parentEmbed.map((v) => Math.round(v * 0.98 + rng() * 5));
    } else {
      const parentPrefix = words.slice(0, -1).join(' ');
      const parentEmbed = embedMap.get(parentPrefix) || baseEmbed;
      const rng = createRng(hashToken(prefix));

      currentEmbed = new Array(1536);
      for (let j = 0; j < 1536; j++) {
        const domainPull = biasFn(j) * 0.12;
        const noise = rng() * 8;
        currentEmbed[j] = Math.round(parentEmbed[j] * 0.96 + domainPull + noise);
      }
    }

    embedMap.set(prefix, currentEmbed);
    resultEntries.push({
      text: prefix,
      embedding: currentEmbed
    });
  }

  // 4. Estatísticas topológicas
  const pillarCounts = { biologico: 0, computacional: 0, social: 0, filosofico: 0 };
  for (const e of seedEntries) {
    if (pillarCounts[e.pillar] !== undefined) pillarCounts[e.pillar] += 1;
  }

  const level1Branches = {};
  for (const entry of resultEntries) {
    const parts = entry.text.split(' ');
    if (parts.length >= 3 && parts[0] === 'Inteligência' && parts[1] === 'é') {
      level1Branches[parts[2]] = (level1Branches[parts[2]] || 0) + 1;
    }
  }
  const totalLevel1 = Object.values(level1Branches).reduce((a, b) => a + b, 0);
  const sortedBranches = Object.entries(level1Branches)
    .sort((a, b) => b[1] - a[1])
    .map(([token, count]) => ({
      token,
      count,
      ratio: totalLevel1 > 0 ? count / totalLevel1 : 0
    }));

  const serialized = JSON.stringify(resultEntries);
  const byteSize = Buffer.byteLength(serialized, 'utf8');
  const sha256 = crypto.createHash('sha256').update(serialized).digest('hex');

  return {
    entries: resultEntries,
    serialized,
    stats: {
      leafCount: seedEntries.length,
      nodeCount: resultEntries.length,
      orphanCount,
      pillarCounts,
      branches: sortedBranches,
      topTrunk: sortedBranches[0] || { token: '', count: 0, ratio: 0 },
      byteSize,
      sha256
    }
  };
}

function validateGenerated(result) {
  const { stats } = result;
  const errors = [];

  if (stats.orphanCount !== 0) {
    errors.push(`Encontrados ${stats.orphanCount} nós órfãos (esperado: 0).`);
  }
  for (const pillar of REQUIRED_PILLARS) {
    if (!stats.pillarCounts[pillar] || stats.pillarCounts[pillar] <= 0) {
      errors.push(`Pilar ontológico vazio: ${pillar}.`);
    }
  }
  if (stats.leafCount < LEAF_MIN || stats.leafCount > LEAF_MAX) {
    errors.push(`Número de folhas (${stats.leafCount}) fora do intervalo [${LEAF_MIN}, ${LEAF_MAX}].`);
  }
  if (stats.nodeCount < NODE_MIN || stats.nodeCount > NODE_MAX) {
    errors.push(`Número de nós (${stats.nodeCount}) fora do intervalo [${NODE_MIN}, ${NODE_MAX}].`);
  }
  if (stats.topTrunk.ratio > MAX_TOP_TRUNK_RATIO) {
    errors.push(
      `Tronco dominante "${stats.topTrunk.token}" excede o teto de ${(MAX_TOP_TRUNK_RATIO * 100).toFixed(0)}%: ${(stats.topTrunk.ratio * 100).toFixed(1)}%.`
    );
  }
  if (stats.byteSize > MAX_JSON_BYTES) {
    errors.push(
      `Tamanho JSON (${(stats.byteSize / 1024 / 1024).toFixed(2)} MB) excede o orçamento máximo de 25 MB.`
    );
  }

  return errors;
}

function parseCliArgs(argv) {
  const args = {
    check: false,
    write: false,
    seedPath: DEFAULT_SEED_PATH,
    outputPath: DEFAULT_OUTPUT_PATH
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--check') {
      args.check = true;
    } else if (token === '--write') {
      args.write = true;
    } else if (token === '--input' && argv[i + 1]) {
      args.seedPath = path.resolve(process.cwd(), argv[++i]);
    } else if (token === '--output' && argv[i + 1]) {
      args.outputPath = path.resolve(process.cwd(), argv[++i]);
    } else if (token === '--help' || token === '-h') {
      console.log(
        'Uso: node generate_dataset_pt.js [--check] [--write] [--input <seed.json>] [--output <dataset.json>]\n' +
          '  --check   Valida fecho de prefixos, 4 pilares, limites de tronco e determinismo sem sobrescrever ficheiros.\n' +
          '  --write   Escreve o dataset gerado em data/inteligencia_e.json (ou --output) após validação.\n'
      );
      process.exit(0);
    }
  }

  // Modo seguro por omissão: nunca sobrescrever datasets versionados sem --write explícito
  if (!args.write) {
    args.check = true;
  }
  return args;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const firstRun = generateDataset({ seedPath: args.seedPath });
  const errors = validateGenerated(firstRun);

  if (args.check) {
    // Verificação explícita de determinismo (duas gerações idênticas)
    const secondRun = generateDataset({ seedPath: args.seedPath });
    if (firstRun.stats.sha256 !== secondRun.stats.sha256) {
      errors.push(
        `Falha de determinismo: digest 1 (${firstRun.stats.sha256}) != digest 2 (${secondRun.stats.sha256}).`
      );
    }
  }

  const { stats } = firstRun;
  console.log(`Corpus carregado: ${stats.leafCount} folhas finais calibradas (${path.relative(__dirname, args.seedPath)}).`);
  console.log(`Pilares ontológicos: ${REQUIRED_PILLARS.map((p) => `${p}=${stats.pillarCounts[p]}`).join(', ')}`);
  console.log(`Total de nós prefixos gerados (Fecho Estrito): ${stats.nodeCount}`);
  console.log(`✓ Validação formal: ${stats.orphanCount} nós órfãos. Fecho topológico 100% perfeito.`);

  console.log("\n--- Distribuição Topológica de Nós após 'Inteligência é' ---");
  stats.branches.forEach(({ token, count, ratio }) => {
    console.log(`- "${token}": ${count} nós (${(ratio * 100).toFixed(1)}%)`);
  });

  const sizeMB = (stats.byteSize / 1024 / 1024).toFixed(2);
  console.log(`\nTamanho estimado em disco: ${sizeMB} MB | SHA-256 determinístico: ${stats.sha256.slice(0, 16)}…`);

  if (errors.length > 0) {
    console.error('\n✗ Falhas de validação:');
    errors.forEach((err) => console.error(`  - ${err}`));
    process.exit(1);
  }

  if (args.write) {
    fs.writeFileSync(args.outputPath, firstRun.serialized, 'utf8');
    console.log(`\n✓ Dataset v2 gravado em ${args.outputPath} (formato compacto, ${sizeMB} MB).`);
  } else {
    console.log('\n✓ Modo --check concluído com sucesso (nenhum dataset versionado foi alterado; passe --write para gravar).');
  }
}

module.exports = {
  REQUIRED_PILLARS,
  MAX_TOP_TRUNK_RATIO,
  classifyDomain,
  loadSeedCorpus,
  generateDataset,
  validateGenerated
};

if (require.main === module) {
  main();
}
