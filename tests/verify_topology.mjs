import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATASET_PATH = path.join(ROOT_DIR, 'data', 'inteligencia_e.json');
const SEED_PATH = path.join(ROOT_DIR, 'data', 'seed_leaves_pt_v2.json');

const require = createRequire(import.meta.url);
const {
  REQUIRED_PILLARS,
  MAX_TOP_TRUNK_RATIO,
  generateDataset,
  validateGenerated
} = require(path.join(ROOT_DIR, 'generate_dataset_pt.js'));

const PILLAR_PATTERNS = {
  biologico: /biológic|ecológic|evolu|sináptic|organism|homeostase|adapt|estímul|fisiológic|plasticidade|sobreviv|ambiente|natureza|espécie|vida/i,
  computacional: /computacion|algoritm|cibernétic|vetori|redes|parâmetr|probabilístic|inferência|modelo|otimi|estocástic|dados|informaç|process|sistem|máquina|artificial/i,
  social: /social|sociais|comunica|colabora|interpesso|empáti|empatia|cultura|comunidade|sociedade|coopera|coletiv|relaç|humana|humano|interaç/i,
  filosofico: /filosófic|moral|étic|consciênc|sentido|sabedoria|reflexiv|transcend|discernimento|pondera|escolhas|existênc|verdade|significad|pensament|criativ/i
};

/**
 * Reconstructs the prefix tree using the exact insertion & nDown counting
 * semantics of `mind/Build.js`.
 */
function buildPrefixTree(entries) {
  const nodesById = new Map();
  const nodes = [];

  for (const obj of entries) {
    const id = obj.text;
    const words = id.trim().split(' ');
    const parentId = words.length === 1 ? null : words.slice(0, -1).join(' ');
    let parent = parentId === null ? null : nodesById.get(parentId) || null;

    if (!nodesById.has(id)) {
      const node = {
        id,
        name: words.at(-1),
        parent,
        to: [],
        nDown: 1
      };
      nodesById.set(id, node);
      nodes.push(node);
      if (parent) parent.to.push(node);
      while (parent) {
        parent.nDown += 1;
        parent = parent.parent;
      }
    }
  }

  return { root: nodes[0], nodes, nodesById };
}

/**
 * Evaluates softmax / power-temperature transition probabilities mirroring
 * `mind/Draw.js` (`recalculateTemperatureWeights`), computes exact leaf
 * Shannon entropy (bits), and draws N deterministic Monte Carlo trajectories.
 */
function simulateTemperatureSampling(tree, temperature, sampleCount = 1000, seed = 20261011) {
  const tau = Math.max(temperature / 1.6, 0.015);
  const invTau = 1.0 / tau;

  const probMap = new Map();
  const flowMap = new Map();
  const leaves = [];

  flowMap.set(tree.root.id, 1.0);
  const queue = [tree.root];

  while (queue.length > 0) {
    const parent = queue.shift();
    const children = parent.to;
    if (children.length === 0) {
      leaves.push(parent);
      continue;
    }

    const totalDown = children.reduce((acc, child) => acc + (child.nDown || 1), 0);
    // Numerically stable log-sum-exp softmax equivalent to (rawProb)^(1/tau) / Z
    const logits = children.map((child) => Math.log((child.nDown || 1) / totalDown) * invTau);
    const maxLogit = Math.max(...logits);
    const exps = logits.map((l) => Math.exp(l - maxLogit));
    const sumExp = exps.reduce((a, b) => a + b, 0);

    const childProbs = exps.map((e) => e / sumExp);
    const probSum = childProbs.reduce((a, b) => a + b, 0);
    assert.ok(
      Math.abs(probSum - 1.0) < 1e-9,
      `Child probabilities must sum to 1.0 at "${parent.id}" (got ${probSum})`
    );

    probMap.set(parent.id, childProbs);
    const parentFlow = flowMap.get(parent.id);
    children.forEach((child, idx) => {
      flowMap.set(child.id, parentFlow * childProbs[idx]);
      queue.push(child);
    });
  }

  let shannonEntropyBits = 0;
  let maxLeafFlow = 0;
  let totalLeafFlow = 0;

  for (const leaf of leaves) {
    const p = flowMap.get(leaf.id) || 0;
    totalLeafFlow += p;
    if (p > maxLeafFlow) maxLeafFlow = p;
    if (p > 0) shannonEntropyBits -= p * Math.log2(p);
  }

  // Deterministic LCG PRNG for reproducible Monte Carlo path sampling
  let state = seed >>> 0;
  const nextRandom = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };

  const sampledCounts = new Map();
  for (let i = 0; i < sampleCount; i++) {
    let cursor = tree.root;
    while (cursor.to.length > 0) {
      const probs = probMap.get(cursor.id);
      const r = nextRandom();
      let acc = 0;
      let chosen = cursor.to[cursor.to.length - 1];
      for (let j = 0; j < cursor.to.length; j++) {
        acc += probs[j];
        if (r <= acc) {
          chosen = cursor.to[j];
          break;
        }
      }
      cursor = chosen;
    }
    sampledCounts.set(cursor.id, (sampledCounts.get(cursor.id) || 0) + 1);
  }

  let empiricalEntropyBits = 0;
  for (const count of sampledCounts.values()) {
    const p = count / sampleCount;
    empiricalEntropyBits -= p * Math.log2(p);
  }

  return {
    temperature,
    leafCount: leaves.length,
    totalLeafFlow,
    maxLeafFlow,
    shannonEntropyBits,
    empiricalEntropyBits,
    uniqueSampledPaths: sampledCounts.size
  };
}

const datasetRaw = fs.readFileSync(DATASET_PATH, 'utf8');
const datasetEntries = JSON.parse(datasetRaw);
const datasetTree = buildPrefixTree(datasetEntries);

test('data/inteligencia_e.json has valid JSON schema, UTF-8 integrity, and root node structure', () => {
  assert.ok(Array.isArray(datasetEntries), 'Dataset must be a JSON array');
  assert.ok(datasetEntries.length >= 1000, `Expected >= 1000 nodes, got ${datasetEntries.length}`);

  const stats = fs.statSync(DATASET_PATH);
  assert.ok(
    stats.size <= 25 * 1024 * 1024,
    `Dataset size ${(stats.size / 1024 / 1024).toFixed(2)} MB exceeds 25 MB budget`
  );

  for (let i = 0; i < datasetEntries.length; i++) {
    const entry = datasetEntries[i];
    assert.equal(typeof entry.text, 'string', `Entry ${i} text must be string`);
    assert.ok(entry.text.trim().length > 0, `Entry ${i} text must be non-empty`);
    assert.ok(!entry.text.includes('\uFFFD'), `Entry ${i} contains corrupted UTF-8 replacement char`);
    assert.ok(Array.isArray(entry.embedding), `Entry ${i} embedding must be an array`);
    assert.equal(entry.embedding.length, 1536, `Entry ${i} embedding must have 1536 dimensions`);
  }

  // Spot-check finite numbers across beginning, middle, and end embeddings
  for (const idx of [0, Math.floor(datasetEntries.length / 2), datasetEntries.length - 1]) {
    for (const val of datasetEntries[idx].embedding) {
      assert.ok(Number.isFinite(val), `Non-finite embedding value at entry ${idx}`);
    }
  }

  assert.equal(datasetTree.root.id, 'Inteligência', 'Root node must be "Inteligência"');
  const promptNode = datasetTree.nodesById.get('Inteligência é');
  assert.ok(promptNode, 'Prompt node "Inteligência é" must exist');
  assert.equal(promptNode.parent, datasetTree.root, '"Inteligência é" must attach directly to root');
  assert.ok(promptNode.to.length >= 3, `Expected >= 3 primary branches, got ${promptNode.to.length}`);

  // Verify monotonic nDown from parent to children on primary tree
  for (const node of datasetTree.nodes) {
    assert.ok(node.nDown >= 1, `Node "${node.id}" must have nDown >= 1`);
    if (node.parent) {
      assert.ok(
        node.parent.nDown > node.nDown,
        `Parent "${node.parent.id}" nDown (${node.parent.nDown}) must exceed child "${node.id}" (${node.nDown})`
      );
    }
  }
});

test('4-pillar canopy dispersion and top-trunk dominance bounds hold for tracked dataset and v2 seed canopy', () => {
  // 1. Tracked data/inteligencia_e.json: non-empty 4-pillar semantic presence & non-monolithic canopy
  for (const [pillar, pattern] of Object.entries(PILLAR_PATTERNS)) {
    const hits = datasetEntries.filter((entry) => pattern.test(entry.text)).length;
    assert.ok(hits > 0, `Tracked dataset must contain non-empty "${pillar}" pillar dispersion (got ${hits})`);
  }

  const level3Counts = {};
  for (const entry of datasetEntries) {
    const parts = entry.text.split(' ');
    if (parts.length >= 3 && parts[0] === 'Inteligência' && parts[1] === 'é') {
      level3Counts[parts[2]] = (level3Counts[parts[2]] || 0) + 1;
    }
  }
  const trunkTokens = Object.keys(level3Counts);
  const totalLevel3 = Object.values(level3Counts).reduce((a, b) => a + b, 0);
  const maxTrackedShare = Math.max(...Object.values(level3Counts)) / totalLevel3;

  assert.ok(trunkTokens.length >= 5, `Expected >= 5 level-3 trunks, got ${trunkTokens.length}`);
  assert.ok(
    maxTrackedShare < 0.80,
    `Top-trunk dominance ${(maxTrackedShare * 100).toFixed(1)}% must stay strictly below 80%`
  );

  // 2. Reproducible v2 seed leaves (data/seed_leaves_pt_v2.json) & generator strict REQ-1..REQ-4 gates
  const seed = JSON.parse(fs.readFileSync(SEED_PATH, 'utf8'));
  assert.ok(seed.pillars && typeof seed.pillars === 'object', 'Seed file must declare 4 pillars');

  const seenLeaves = new Set();
  const totalSeedLeaves = REQUIRED_PILLARS.reduce((sum, p) => sum + (seed.pillars[p]?.length || 0), 0);

  for (const pillar of REQUIRED_PILLARS) {
    const leaves = seed.pillars[pillar];
    assert.ok(Array.isArray(leaves) && leaves.length > 0, `Seed pillar "${pillar}" must be non-empty`);
    const share = leaves.length / totalSeedLeaves;
    assert.ok(
      share >= 0.20 && share <= 0.30,
      `Seed pillar "${pillar}" balance ${(share * 100).toFixed(1)}% must lie within 20%-30%`
    );
    for (const leaf of leaves) {
      assert.ok(leaf.startsWith('Inteligência é '), `Leaf must start with prompt: "${leaf}"`);
      assert.ok(leaf.endsWith('.'), `Leaf must end with period: "${leaf}"`);
      assert.ok(!seenLeaves.has(leaf), `Duplicate seed leaf detected: "${leaf}"`);
      seenLeaves.add(leaf);
    }
  }

  const generated = generateDataset({ seedPath: SEED_PATH });
  const validationErrors = validateGenerated(generated);
  assert.deepEqual(validationErrors, [], `Generator validation errors: ${validationErrors.join('; ')}`);
  assert.equal(generated.stats.orphanCount, 0, 'Generated v2 canopy must have zero orphan nodes');
  assert.ok(
    generated.stats.topTrunk.ratio <= MAX_TOP_TRUNK_RATIO,
    `v2 top-trunk "${generated.stats.topTrunk.token}" (${(generated.stats.topTrunk.ratio * 100).toFixed(1)}%) must be <= 35%`
  );
});

test('simulated softmax temperature sampling (T=0.0, T=0.7, T=1.6) strictly increases Shannon entropy and unique-path diversity', () => {
  const sim00 = simulateTemperatureSampling(datasetTree, 0.0);
  const sim07 = simulateTemperatureSampling(datasetTree, 0.7);
  const sim16 = simulateTemperatureSampling(datasetTree, 1.6);

  for (const sim of [sim00, sim07, sim16]) {
    assert.ok(
      Math.abs(sim.totalLeafFlow - 1.0) < 1e-6,
      `Total leaf probability mass at T=${sim.temperature} must sum to 1.0 (got ${sim.totalLeafFlow})`
    );
  }

  assert.ok(
    sim00.shannonEntropyBits < sim07.shannonEntropyBits &&
      sim07.shannonEntropyBits < sim16.shannonEntropyBits,
    `Expected strictly increasing exact Shannon entropy H(0.0)=${sim00.shannonEntropyBits.toFixed(3)} < H(0.7)=${sim07.shannonEntropyBits.toFixed(3)} < H(1.6)=${sim16.shannonEntropyBits.toFixed(3)}`
  );

  assert.ok(
    sim00.empiricalEntropyBits < sim07.empiricalEntropyBits &&
      sim07.empiricalEntropyBits < sim16.empiricalEntropyBits,
    `Expected strictly increasing empirical entropy across T=0.0, 0.7, 1.6`
  );

  assert.ok(
    sim00.uniqueSampledPaths < sim07.uniqueSampledPaths &&
      sim07.uniqueSampledPaths < sim16.uniqueSampledPaths,
    `Expected strictly higher unique-path diversity: T=0.0 (${sim00.uniqueSampledPaths}) < T=0.7 (${sim07.uniqueSampledPaths}) < T=1.6 (${sim16.uniqueSampledPaths})`
  );

  assert.ok(
    sim00.maxLeafFlow > sim07.maxLeafFlow && sim07.maxLeafFlow > sim16.maxLeafFlow,
    `Expected top-path concentration to relax monotonically from T=0.0 to T=1.6`
  );

  // Also confirm temperature dynamics on the reproducible v2 4-pillar seed canopy
  const v2Generated = generateDataset({ seedPath: SEED_PATH });
  const v2Tree = buildPrefixTree(v2Generated.entries);
  const v2Sim00 = simulateTemperatureSampling(v2Tree, 0.0);
  const v2Sim07 = simulateTemperatureSampling(v2Tree, 0.7);
  const v2Sim16 = simulateTemperatureSampling(v2Tree, 1.6);

  assert.ok(
    v2Sim00.shannonEntropyBits < v2Sim07.shannonEntropyBits &&
      v2Sim07.shannonEntropyBits < v2Sim16.shannonEntropyBits,
    `v2 seed canopy must show strictly increasing Shannon entropy across T=0.0, 0.7, 1.6`
  );
  assert.ok(
    v2Sim16.uniqueSampledPaths > v2Sim00.uniqueSampledPaths,
    `v2 seed canopy must show strictly higher unique-path diversity at T=1.6 (${v2Sim16.uniqueSampledPaths}) vs T=0.0 (${v2Sim00.uniqueSampledPaths})`
  );
});
