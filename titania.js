// ══════════════════════════════════════════
// CONSTANTS
// ══════════════════════════════════════════
const STORAGE_KEY = 'titania_memory_v2';
const MAX_REPOS   = 15;

const STEPS = [
  'Conectando con GitHub...','Leyendo árbol de archivos...',
  'Mapeando dependencias...','Calculando estadísticas...',
  'Detectando deuda técnica...','Comparando con memoria...','Generando reporte...',
];

const LANG_MAP = {
  ipynb:'Jupyter Notebook',
  py:'Python',js:'JavaScript',ts:'TypeScript',jsx:'React/JSX',tsx:'React/TSX',
  java:'Java',kt:'Kotlin',swift:'Swift',go:'Go',rs:'Rust',
  cpp:'C++',c:'C',cs:'C#',php:'PHP',rb:'Ruby',
  html:'HTML',css:'CSS',scss:'SCSS',less:'LESS',sql:'SQL',
  sh:'Shell',bash:'Shell',dart:'Dart',vue:'Vue',svelte:'Svelte',
  cbl:'COBOL',cob:'COBOL',pl:'Perl',r:'R',scala:'Scala',
  ex:'Elixir',exs:'Elixir',erl:'Erlang',hs:'Haskell',
  lua:'Lua',tf:'Terraform',yml:'YAML',yaml:'YAML',
  json:'JSON',xml:'XML',md:'Markdown',
};
const CODE_EXT  = new Set(['py','js','ts','jsx','tsx','ipynb','java','kt','swift','go','rs','cpp','c','cs','php','rb','scss','less','sql','sh','bash','dart','vue','svelte','cbl','cob','pl','r','scala','ex','exs','erl','hs','lua','tf']);
const TEST_PAT  = ['/test','/tests','/spec','/specs','/__tests__','_test.','_spec.','.test.','.spec.'];
const CI_PAT    = ['.github/workflows','.travis.yml','circle.yml','.circleci','jenkinsfile','gitlab-ci','.drone.yml'];
const DEBT_PAT  = ['todo','fixme','hack','workaround','legacy','deprecated','old_','backup_','temp_','tmp_'];
const CFG_FILES = ['package.json','requirements.txt','go.mod','cargo.toml','pom.xml','build.gradle','gemfile','composer.json','pyproject.toml'];

// ══════════════════════════════════════════
// STATE
// ══════════════════════════════════════════
let repoCount = 1;
let _si = 0, _stmr = null;
let _multiResults = [];

// ══════════════════════════════════════════
// REPO COUNT UI
// ══════════════════════════════════════════
function setCount(delta) {
  repoCount = Math.max(1, Math.min(MAX_REPOS, repoCount + delta));
  applyCount();
}
function setCountTo(n) {
  repoCount = Math.max(1, Math.min(MAX_REPOS, n));
  applyCount();
}
function applyCount() {
  document.getElementById('cnt-display').textContent = repoCount;
  document.querySelectorAll('.cnt-preset').forEach(btn => {
    btn.classList.remove('active');
    if (parseInt(btn.textContent) === repoCount) btn.classList.add('active');
  });
  renderRepoInputs();
  const lbl = repoCount === 1 ? '1 Repositorio' : `${repoCount} Repositorios Simultáneamente`;
  document.getElementById('gbtn').textContent = `Analizar ${lbl} →`;
  document.getElementById('repos-label').textContent =
    repoCount === 1 ? 'Repositorio GitHub' : `${repoCount} Repositorios GitHub`;
}

function renderRepoInputs() {
  const c = document.getElementById('repo-inputs');
  c.innerHTML = '';
  for (let i = 0; i < repoCount; i++) {
    const row = document.createElement('div');
    row.className = 'repo-input-row' + (i === 0 ? ' primary' : '');
    row.innerHTML = `
      <div class="repo-idx">${i + 1}</div>
      <input class="finp" type="url" id="repo-url-${i}"
        placeholder="https://github.com/usuario/repo"
        autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false"
        style="margin-bottom:0"/>`;
    if (i > 0) row.style.marginTop = '8px';
    c.appendChild(row);
    const inp = row.querySelector('input');
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') start(); });
  }
}

// ══════════════════════════════════════════
// MEMORY
// ══════════════════════════════════════════
function loadMemory() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); }
  catch(_) { return []; }
}
function saveToMemory(data) {
  const mem = loadMemory();
  const idx = mem.findIndex(m => m.repoName === data.repoName);
  if (idx !== -1) mem.splice(idx, 1);
  mem.unshift({ ...data, date: new Date().toISOString() });
  if (mem.length > 500) mem.pop();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(mem));
  updateMemBadge();
}
function updateMemBadge() {
  const n = loadMemory().length;
  document.getElementById('mem-btn').textContent = n + ' análisis';
}
function clearMemory() {
  if (!confirm('¿Borrar toda la memoria de Titania? Esta acción no se puede deshacer.')) return;
  localStorage.removeItem(STORAGE_KEY);
  updateMemBadge();
  renderMemPanel();
}
function getMemoryInsights(mem) {
  if (mem.length < 2) return null;
  const scores   = mem.map(m => m.score);
  const avgScore = Math.round(scores.reduce((a,b) => a+b, 0) / scores.length);
  const noTests  = mem.filter(m => !m.hasTests).length;
  const noCI     = mem.filter(m => !m.hasCI).length;
  const langs = {};
  mem.forEach(m => Object.keys(m.languages || {}).forEach(l => { langs[l] = (langs[l]||0)+1; }));
  const topLang = Object.entries(langs).sort((a,b) => b[1]-a[1])[0];
  const trend = scores.length >= 3
    ? (scores[0] > scores[2] ? 'up' : scores[0] < scores[2] ? 'down' : 'flat')
    : 'flat';
  return { avgScore, noTests, noCI, topLang, total: mem.length, langs, trend };
}

// ══════════════════════════════════════════
// LEARNING CHART (SVG)
// ══════════════════════════════════════════
function renderScoreChart(mem) {
  if (mem.length < 2) return '';
  const data   = mem.slice(0, 20).reverse();
  const scores = data.map(m => m.score);
  const W = 300, H = 110, PX = 28, PY = 16;
  const xStep  = (W - PX * 2) / Math.max(scores.length - 1, 1);
  const yScale = (H - PY * 2) / 100;
  const pts    = scores.map((s, i) => ({ x: PX + i * xStep, y: H - PY - s * yScale }));

  let sp = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i-1], c = pts[i];
    const cpx = (p.x + c.x) / 2;
    sp += ` C ${cpx} ${p.y}, ${cpx} ${c.y}, ${c.x} ${c.y}`;
  }
  const lastPt  = pts[pts.length - 1], firstPt = pts[0];
  const fillPath = sp + ` L ${lastPt.x} ${H - PY} L ${firstPt.x} ${H - PY} Z`;

  const gridLines = [0, 25, 50, 75, 100].map(v => {
    const y = H - PY - v * yScale;
    return `<line x1="${PX}" y1="${y}" x2="${W-PX}" y2="${y}" stroke="rgba(255,255,255,0.04)" stroke-width="1"/>
            <text x="${PX-4}" y="${y+3}" text-anchor="end" fill="#485460" font-size="7" font-family="DM Mono,monospace">${v}</text>`;
  }).join('');

  const dots = pts.map((p, i) => {
    const s = scores[i];
    const col = s >= 65 ? '#28C87A' : s >= 45 ? '#D48828' : '#D94848';
    const label = i === pts.length - 1 ? `<text x="${p.x}" y="${p.y - 8}" text-anchor="middle" fill="${col}" font-size="8" font-family="DM Mono,monospace">${s}</text>` : '';
    return `<circle cx="${p.x}" cy="${p.y}" r="3" fill="${col}" stroke="#050709" stroke-width="1.5"/>${label}`;
  }).join('');

  const firstDate = new Date(data[0].date).toLocaleDateString('es-MX',{day:'2-digit',month:'short'});
  const lastDate  = new Date(data[data.length-1].date).toLocaleDateString('es-MX',{day:'2-digit',month:'short'});
  const xLabels = pts.length > 1
    ? `<text x="${pts[0].x}" y="${H-1}" text-anchor="middle" fill="#485460" font-size="7" font-family="DM Mono,monospace">${firstDate}</text>
       <text x="${pts[pts.length-1].x}" y="${H-1}" text-anchor="middle" fill="#485460" font-size="7" font-family="DM Mono,monospace">${lastDate}</text>`
    : '';

  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block;overflow:visible">
    <defs>
      <linearGradient id="cg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#C49A38" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#C49A38" stop-opacity="0"/>
      </linearGradient>
    </defs>
    ${gridLines}
    <path d="${fillPath}" fill="url(#cg)"/>
    <path d="${sp}" fill="none" stroke="#C49A38" stroke-width="1.5" stroke-linecap="round"/>
    ${dots}
    ${xLabels}
  </svg>`;
}

function renderLangChart(ins) {
  if (!ins || !ins.langs) return '';
  const sorted = Object.entries(ins.langs).sort((a,b) => b[1]-a[1]).slice(0, 6);
  const max = sorted[0]?.[1] || 1;
  return sorted.map(([lang, count]) => {
    const pct = Math.round(count / ins.total * 100);
    const w   = Math.round(count / max * 100);
    return `<div class="lang-chart-row">
      <div class="lang-chart-name">${lang}</div>
      <div class="lang-chart-bg"><div class="lang-chart-fill" style="width:${w}%"></div></div>
      <div class="lang-chart-pct">${pct}%</div>
    </div>`;
  }).join('');
}

// ══════════════════════════════════════════
// SCREENS
// ══════════════════════════════════════════
function show(id) {
  document.querySelectorAll('.scr').forEach(s => s.classList.remove('on'));
  document.getElementById(id).classList.add('on');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  const backBtn = document.getElementById('back-btn');
  if (backBtn) backBtn.style.display = id === 'home' ? 'none' : 'flex';
}
function goHome() {
  document.getElementById('res').innerHTML = '';
  document.getElementById('gbtn').disabled = false;
  document.getElementById('ferr').style.display = 'none';
  stopSteps();
  hideLiveLearning();
  show('home');
}
function toggleMem() {
  if (document.getElementById('mem-panel').classList.contains('on')) {
    show('home');
  } else {
    renderMemPanel();
    show('mem-panel');
  }
}

function renderMemPanel() {
  const mem = loadMemory();
  const ins = getMemoryInsights(mem);
  const avgScore = ins ? ins.avgScore : 0;

  document.getElementById('mp-stats').innerHTML = `
    <div class="mp-stat"><span class="mp-sn">${mem.length}</span><span class="mp-sl">Analizados</span></div>
    <div class="mp-stat"><span class="mp-sn" style="color:${avgScore>=65?'var(--grn)':avgScore>=45?'var(--amb)':'var(--red)'}">${avgScore||'—'}</span><span class="mp-sl">Score Promedio</span></div>
    <div class="mp-stat"><span class="mp-sn">${ins?ins.noCI:0}</span><span class="mp-sl">Sin CI/CD</span></div>`;

  const chartSection = document.getElementById('score-chart-section');
  if (mem.length >= 2) {
    chartSection.style.display = 'block';
    document.getElementById('score-chart-svg').innerHTML = renderScoreChart(mem);
    const trendBadge = document.getElementById('trend-badge');
    const trend = ins?.trend || 'flat';
    trendBadge.className = 'chart-trend ' + (trend === 'up' ? 'trend-up' : trend === 'down' ? 'trend-down' : 'trend-flat');
    trendBadge.textContent = trend === 'up' ? '↑ Mejorando' : trend === 'down' ? '↓ Declinando' : '→ Estable';
  } else {
    chartSection.style.display = 'none';
  }

  const langSection = document.getElementById('lang-chart-section');
  if (ins && ins.langs && Object.keys(ins.langs).length > 0) {
    langSection.style.display = 'block';
    document.getElementById('lang-chart-body').innerHTML = renderLangChart(ins);
  } else {
    langSection.style.display = 'none';
  }

  const insEl = document.getElementById('mp-insight');
  if (ins && mem.length >= 2) {
    insEl.style.display = 'block';
    insEl.innerHTML = `
      <span class="mp-insight-title">Lo que Titania ha aprendido</span>
      ${ins.noTests > 0 ? `<b style="color:var(--txh)">${ins.noTests} de ${ins.total}</b> proyectos no tienen tests automatizados.<br>` : ''}
      ${ins.noCI > 0 ? `<b style="color:var(--txh)">${ins.noCI} de ${ins.total}</b> proyectos carecen de pipeline CI/CD.<br>` : ''}
      ${ins.topLang ? `Lenguaje más común en tu historial: <b style="color:var(--gold)">${ins.topLang[0]}</b> (${ins.topLang[1]} proyectos).<br>` : ''}
      Score promedio de salud: <b style="color:var(--txh)">${ins.avgScore}/100</b>.`;
  } else {
    insEl.style.display = 'none';
  }

  const listEl = document.getElementById('mem-list');
  if (mem.length === 0) {
    listEl.innerHTML = '<div class="mp-empty">Aún no hay análisis guardados.<br>Analiza un repositorio para empezar a construir la memoria de Titania.</div>';
    return;
  }
  listEl.innerHTML = mem.map((m, i) => {
    const sc  = m.score || 0;
    const col = sc >= 65 ? 'var(--grn)' : sc >= 45 ? 'var(--amb)' : 'var(--red)';
    const date = new Date(m.date).toLocaleDateString('es-MX',{day:'2-digit',month:'short',year:'numeric'});
    return `<div class="mem-item" onclick="replayResult(${i})">
      <div class="mem-score" style="color:${col}">${sc}</div>
      <div class="mem-info">
        <div class="mem-repo">${m.repoName}</div>
        <div class="mem-date">${date} · ${m.totalFiles} archivos · ${m.languagesCount} lenguajes</div>
      </div>
      <div class="mem-arrow">›</div>
    </div>`;
  }).join('');
}

function replayResult(idx) {
  const mem = loadMemory();
  if (!mem[idx]) return;
  show('res');
  renderResults(mem[idx], mem[idx].repoName, true);
}

// ══════════════════════════════════════════
// LIVE LEARNING DISPLAY
// ══════════════════════════════════════════
let _llTimer = null;
function showLiveLearning(repoName) {
  const ll = document.getElementById('live-learn');
  const llItems = document.getElementById('ll-items');
  ll.style.display = 'block';
  llItems.innerHTML = '';
  const msgs = [
    ['Repositorio', repoName],
    ['Estado', 'Accediendo al árbol de archivos...'],
    ['Progreso', 'Mapeando estructura del proyecto...'],
  ];
  msgs.forEach((m, i) => {
    setTimeout(() => addLLItem(m[0], m[1]), i * 600);
  });
}
function updateLiveLearning(key, val) {
  const llItems = document.getElementById('ll-items');
  const existing = [...llItems.querySelectorAll('.ll-item')].find(
    el => el.querySelector('.ll-key')?.textContent === key
  );
  if (existing) {
    existing.querySelector('.ll-val').textContent = val;
  } else {
    addLLItem(key, val);
  }
}
function addLLItem(key, val) {
  const llItems = document.getElementById('ll-items');
  const div = document.createElement('div');
  div.className = 'll-item';
  div.innerHTML = `<span class="ll-key">${key}</span><span class="ll-val">${val}</span>`;
  llItems.appendChild(div);
}
function hideLiveLearning() {
  document.getElementById('live-learn').style.display = 'none';
}

// ══════════════════════════════════════════
// LOADING STEPS
// ══════════════════════════════════════════
function startSteps() {
  _si = 0;
  const el = document.getElementById('lstep');
  if (el) el.textContent = STEPS[0];
  _stmr = setInterval(() => {
    _si = (_si + 1) % STEPS.length;
    const el = document.getElementById('lstep');
    if (!el) return;
    el.style.opacity = '0';
    setTimeout(() => { el.textContent = STEPS[_si]; el.style.opacity = '1'; }, 280);
  }, 2200);
}
function stopSteps() { clearInterval(_stmr); }

// ══════════════════════════════════════════
// GITHUB API
// ══════════════════════════════════════════
function parseGH(url) {
  const m = url.match(/github\.com\/([^\/]+)\/([^\/\s?#]+)/);
  return m ? { owner: m[1], repo: m[2].replace(/\.git$/, '') } : null;
}
async function ghFetch(url) {
  const headers = { 'Accept': 'application/vnd.github.v3+json' };
  const check = async r => {
    if (r.status === 404) throw new Error('Repositorio no encontrado o es privado.');
    if (r.status === 403) throw new Error('Límite de GitHub alcanzado. Espera unos minutos.');
    if (!r.ok) throw new Error('Error de GitHub: ' + r.status);
    return r.json();
  };
  try { return await check(await fetch(url, { headers })); }
  catch(e) {
    try {
      return await check(await fetch('https://corsproxy.io/?' + encodeURIComponent(url), { headers }));
    } catch(e2) { throw new Error('No se pudo conectar con GitHub.'); }
  }
}
async function getTree(owner, repo) {
  const d = await ghFetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/HEAD?recursive=1`);
  if (d.truncated) {
    try {
      const d2 = await ghFetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/main?recursive=1`);
      return d2.tree || d.tree || [];
    } catch(_) { return d.tree || []; }
  }
  return d.tree || [];
}
async function getRepoMeta(owner, repo) {
  try {
    const d = await ghFetch(`https://api.github.com/repos/${owner}/${repo}`);
    return { description: d.description||'', stars: d.stargazers_count||0, forks: d.forks_count||0, created: d.created_at?d.created_at.split('T')[0]:'', updated: d.updated_at?d.updated_at.split('T')[0]:'' };
  } catch(_) { return {}; }
}

// ══════════════════════════════════════════
// ANALYSIS ENGINE v0.4 — Context-Aware
// ══════════════════════════════════════════

// ── REPO CLASSIFIER ──────────────────────
function classifyRepo(files, paths, languages) {
  const allPaths = paths.join(' ');
  const langs    = Object.keys(languages);
  const notebookFiles = files.filter(f => f.path.endsWith('.ipynb'));
  const pyFiles       = files.filter(f => f.path.endsWith('.py'));
  const notebookCount = notebookFiles.length;

  const mlDirs    = ['data/','models/','notebooks/','experiments/','checkpoints/','datasets/','features/','embeddings/'];
  const mlScripts = ['train.py','inference.py','predict.py','evaluate.py','pipeline.py','model.py','dataset.py','preprocess.py','finetune.py'];
  const mlModelExts  = ['.pkl','.h5','.pt','.pth','.onnx','.pb','.bin','.safetensors','.ckpt'];

  const hasMLDirs    = mlDirs.some(d => paths.some(p => p.startsWith(d)));
  const hasMLScripts = mlScripts.some(s => paths.some(p => p.endsWith(s) || p.includes('/'+s)));
  const hasModelFiles= files.some(f => mlModelExts.some(e => f.path.endsWith(e)));
  const hasDVC       = paths.some(p => p.includes('.dvc') || p==='dvc.yaml' || p==='dvc.yml');
  const hasMLFlow    = paths.some(p => p.includes('mlflow') || p.includes('mlruns') || p.includes('wandb'));
  const hasRequirements = paths.some(p => p==='requirements.txt'||p.endsWith('/requirements.txt'));

  let mlScore = 0;
  if (notebookCount >= 1)  mlScore += 4;
  if (notebookCount >= 5)  mlScore += 3;
  if (hasMLDirs)           mlScore += 2;
  if (hasMLScripts)        mlScore += 2;
  if (hasModelFiles)       mlScore += 3;
  if (langs.includes('Python') && (hasMLDirs||notebookCount>=1)) mlScore += 1;

  const eduWords = ['tutorial','course','lesson','exercise','homework','lecture','chapter','workshop','bootcamp','learn','intro','beginner','advanced','practice','challenge','kata','demo'];
  const hasEduWords = eduWords.some(w => allPaths.includes(w));
  const hasExamplesDir = paths.some(p => p.startsWith('examples/')||p.startsWith('demos/')||p.startsWith('exercises/')||p.startsWith('solutions/'));
  const notebookDominant = notebookCount > 0 && notebookCount >= pyFiles.length * 0.5;

  let eduScore = 0;
  if (hasEduWords)       eduScore += 3;
  if (hasExamplesDir)    eduScore += 2;
  if (notebookDominant && notebookCount >= 3) eduScore += 3;
  if (!paths.some(p => CI_PAT.some(c=>p.includes(c))) && notebookCount>=3) eduScore += 1;

  const hasSetupPy  = paths.includes('setup.py');
  const hasPyProject= paths.includes('pyproject.toml');
  const hasInitRoot = paths.includes('__init__.py') || files.some(f => f.path.split('/').length===2 && f.path.endsWith('__init__.py'));
  const hasChangelog= paths.some(p => p.toLowerCase().includes('changelog'));
  const hasDist     = paths.some(p => p.startsWith('dist/')||p.startsWith('build/'));
  let libScore = 0;
  if (hasSetupPy||hasPyProject) libScore += 3;
  if (hasInitRoot)  libScore += 2;
  if (hasDist)      libScore += 2;
  if (hasChangelog) libScore += 1;

  const hasMicroSignals = paths.some(p=>p.includes('docker-compose')) &&
    (paths.some(p=>p.includes('nginx'))||paths.some(p=>p.includes('gateway')));

  const isSmall = files.length < 30;

  const hasGoMain   = paths.some(p => p.endsWith('main.go'));
  const hasCoreDir  = paths.some(p => p.startsWith('core/'));
  const hasBackendD = paths.some(p => p.startsWith('backend/'));
  const isProdSize  = files.length > 300;
  if (isProdSize && (hasGoMain || hasCoreDir || hasBackendD)) eduScore = 0;

  if (mlScore >= 5) return {
    type: 'ml', label: 'Proyecto ML / Data Science',
    icon: '◉', contextLabel: 'Modo: Diagnóstico ML',
    notebookCount, hasDVC, hasMLFlow, hasModelFiles, hasMLScripts,
    hasRequirements, notebookFiles: notebookFiles.map(f=>f.path),
    mlScore,
  };
  if (eduScore >= 4 || (notebookDominant && notebookCount >= 5)) return {
    type: 'educational', label: 'Repositorio Educativo / Tutorial',
    icon: '◎', contextLabel: 'Modo: Evaluación Educativa',
    notebookCount,
  };
  if (libScore >= 4) return {
    type: 'library', label: 'Librería / Paquete de Software',
    icon: '◈', contextLabel: 'Modo: Evaluación de Librería',
    hasChangelog, hasDist,
  };
  if (hasMicroSignals) return {
    type: 'microservice', label: 'Arquitectura de Microservicios',
    icon: '◆', contextLabel: 'Modo: Diagnóstico de Servicios',
  };
  if (isSmall) return {
    type: 'prototype', label: 'Prototipo / Experimento',
    icon: '◇', contextLabel: 'Modo: Evaluación Ligera',
  };
  return {
    type: 'production', label: 'Aplicación de Producción',
    icon: '◼', contextLabel: 'Modo: Diagnóstico de Producción',
  };
}

// ── DOMAIN-SPECIFIC DEBT ──────────────────
function computeDebt(files, paths, classification, baseData) {
  const { type } = classification;
  const debt = [];

  const { hasTests, hasReadme, hasCI, testRatio, bigFiles,
          rootFiles, dupCandidates, maxDepth, hasLicense,
          hasDocFolder, hasDocker, codeFiles } = baseData;

  if (type === 'ml') {
    const bigNotebooks = files.filter(f => f.path.endsWith('.ipynb') && (f.size||0) > 500000);
    const hasTrainTestDirs = paths.some(p=>p.includes('train/')||p.includes('test/')||p.includes('val/'));
    const hasDataVersioning = classification.hasDVC || paths.some(p=>p.includes('dvc')||p.includes('data_version'));
    const hasReproducibility = paths.some(p=>p.endsWith('requirements.txt')||p.endsWith('environment.yml')||p.endsWith('conda.yaml'));
    const hasExperimentTracking = classification.hasMLFlow;
    const hasInferencePipeline = paths.some(p=>p.includes('inference')||p.includes('serve')||p.includes('deploy')||p.includes('predict'));
    const hasPipelineDef = paths.some(p=>p.includes('pipeline')||p.includes('workflow')||p.endsWith('dvc.yaml'));
    const notebookCount = classification.notebookCount || 0;

    if (!hasDataVersioning)
      debt.push({level:'high', category:'Reproducibilidad', cost:'~2 semanas',
        text:`Sin versionado de datos (DVC, LakeFS). Imposible reproducir experimentos pasados o auditar qué datos generaron cada modelo. Esto invalida cualquier resultado publicado.`});
    if (!hasReproducibility)
      debt.push({level:'high', category:'Entorno', cost:'~3 días',
        text:`Sin archivo de entorno fijo (requirements.txt, environment.yml). El código puede funcionar hoy y fallar mañana por dependencias que actualizaron sklearn, pandas o torch.`});
    if (notebookCount > 0 && !classification.hasMLScripts)
      debt.push({level:'high', category:'Productibilidad', cost:'~1-3 semanas',
        text:`${notebookCount} notebooks sin equivalente en scripts Python. Los notebooks no son desplegables ni testeables. Bloquean el paso a producción y dificultan el code review.`});
    if (!hasTrainTestDirs && !paths.some(p=>p.includes('split')))
      debt.push({level:'high', category:'Data Leakage', cost:'Invalida el modelo',
        text:`Sin separación explícita train/val/test en estructura de directorios. Alta probabilidad de data leakage si el split no está definido en código revisable.`});
    if (!hasExperimentTracking)
      debt.push({level:'med', category:'Trazabilidad', cost:'~1 semana',
        text:`Sin tracking de experimentos (MLflow, W&B, Neptune). No hay forma de comparar runs, reproducir el mejor modelo ni justificar decisiones de hiperparámetros.`});
    if (!hasInferencePipeline)
      debt.push({level:'med', category:'Serving', cost:'~2 semanas',
        text:`Sin pipeline de inferencia separado del entrenamiento. El modelo no puede desplegarse sin refactorización mayor.`});
    if (bigNotebooks.length > 0)
      debt.push({level:'med', category:'Mantenibilidad', cost:'~1 semana',
        text:`${bigNotebooks.length} notebooks superan 500KB — señal de celdas acumuladas, outputs guardados y mezcla de exploración con lógica de negocio.`});
    if (!hasPipelineDef)
      debt.push({level:'med', category:'Automatización', cost:'~1 semana',
        text:`Sin definición de pipeline reproducible (DVC stages, Airflow, Prefect). Cada ejecución depende de memoria humana sobre el orden correcto de pasos.`});
    if (!hasTests)
      debt.push({level:'med', category:'Calidad', cost:'~2 semanas',
        text:`Sin tests de validación de datos ni de modelo. No se detecta automáticamente si el preprocessing genera NaN, si el modelo degrada, o si una nueva versión rompe contratos de datos.`});

  } else if (type === 'educational') {
    const notebookCount = classification.notebookCount || 0;
    if (!hasReadme)
      debt.push({level:'high', category:'Accesibilidad', cost:'~2 horas',
        text:`Sin README. Un estudiante nuevo no puede saber qué cubre el repositorio, en qué orden leer los notebooks, ni cómo instalar el entorno.`});
    const hasEnvironmentFile = paths.some(p=>p.endsWith('requirements.txt')||p.endsWith('environment.yml'));
    if (!hasEnvironmentFile)
      debt.push({level:'high', category:'Ejecutabilidad', cost:'~1 hora',
        text:`Sin archivo de dependencias. Los notebooks fallarán para cualquier persona que intente ejecutarlos en un entorno diferente.`});
    if (notebookCount > 0 && !paths.some(p=>p.includes('index')||p.includes('outline')||p.includes('syllabus')))
      debt.push({level:'med', category:'Navegabilidad', cost:'~3 horas',
        text:`Sin índice o syllabus que indique el orden y propósito de los ${notebookCount} notebooks. Un aprendiz no sabe por dónde empezar.`});
    if (!paths.some(p=>p.includes('solution')||p.includes('answers')||p.includes('completed')))
      debt.push({level:'low', category:'Pedagógico', cost:'~1 día',
        text:`Sin notebooks de solución o respuestas. Los ejercicios sin referencia dificultan el autoaprendizaje.`});

  } else if (type === 'library') {
    if (testRatio < 30 || !hasTests)
      debt.push({level:'high', category:'Confiabilidad', cost:'~3 semanas',
        text:`Cobertura de tests ${testRatio}% — insuficiente para una librería. Cada breaking change publicada puede romper silenciosamente a todos los usuarios downstream.`});
    if (!paths.some(p=>p.toLowerCase().includes('changelog')))
      debt.push({level:'high', category:'Versionado', cost:'~1 día',
        text:`Sin CHANGELOG. Los usuarios de la librería no pueden saber qué cambió entre versiones sin leer el historial de commits.`});
    if (!hasDocFolder && !paths.some(p=>p.includes('sphinx')||p.includes('mkdocs')||p.includes('docusaurus')))
      debt.push({level:'high', category:'Documentación API', cost:'~1 semana',
        text:`Sin documentación de API generada (Sphinx, MkDocs). Una librería sin docs es una caja negra para sus usuarios.`});
    if (!hasCI)
      debt.push({level:'high', category:'Calidad', cost:'~2 días',
        text:`Sin CI/CD. Cada nueva versión publicada puede tener regresiones no detectadas en distintas versiones de Python o dependencias.`});
    if (!hasLicense)
      debt.push({level:'high', category:'Legal', cost:'~1 hora',
        text:`Sin licencia. Sin licencia explícita, nadie puede legalmente usar, modificar ni distribuir este paquete.`});

  } else if (type === 'prototype') {
    if (!hasReadme)
      debt.push({level:'med', category:'Comunicación', cost:'~1 hora',
        text:`Sin README. Un prototipo sin contexto es un puzzle. Documenta qué problema resuelve y cómo ejecutarlo.`});
    if (bigFiles.length > 0)
      debt.push({level:'med', category:'Estructura', cost:'~2 horas',
        text:`${bigFiles.length} archivos pesados. Si el prototipo evoluciona a producción, esto se volverá deuda estructural crítica.`});

  } else {
    if (!hasTests || testRatio < 15)
      debt.push({level:'high', category:'Testabilidad', cost:'~4 semanas',
        text:`Cobertura de tests: ${testRatio}%. Sin tests, refactorizar es apostar. Cada deployment es un riesgo no cuantificado.`});
    if (!hasReadme)
      debt.push({level:'high', category:'Documentación', cost:'~1 día',
        text:`Sin README. El tiempo de onboarding de un developer nuevo es indeterminado.`});
    if (!hasCI)
      debt.push({level:'high', category:'Automatización', cost:'~2 días',
        text:`Sin pipeline CI/CD. Los merges no tienen validación automática. Un bug puede pasar a main sin ser detectado.`});
    if (bigFiles.length > 0)
      debt.push({level:'high', category:'Complejidad', cost:'~1-2 semanas',
        text:`${bigFiles.length} archivos superan 100KB — señal de clases/módulos que mezclan responsabilidades. Dificultan el testing unitario y la revisión de código.`});
    if (rootFiles > 15)
      debt.push({level:'med', category:'Arquitectura', cost:'~3 días',
        text:`${rootFiles} archivos en el directorio raíz. Sin estructura clara de módulos, el costo de navegación aumenta con cada developer nuevo.`});
    if (dupCandidates > 3)
      debt.push({level:'med', category:'DRY', cost:'~1 semana',
        text:`${dupCandidates} patrones de nombres duplicados en múltiples carpetas. Alta probabilidad de lógica copy-paste que diverge silenciosamente.`});
    if (!hasCI && !hasDocker)
      debt.push({level:'med', category:'Portabilidad', cost:'~3 días',
        text:`Sin containerización. El entorno de ejecución no está definido explícitamente.`});
    if (!hasDocFolder && files.length > 80)
      debt.push({level:'med', category:'Arquitectura', cost:'~1 semana',
        text:`Sin directorio /docs para un proyecto de ${files.length} archivos. Las decisiones de arquitectura solo existen en la memoria del equipo.`});
    if (!hasLicense)
      debt.push({level:'low', category:'Legal', cost:'~30 min',
        text:`Sin archivo de licencia. Ambigüedad legal sobre el uso del código por colaboradores y terceros.`});
    if (maxDepth > 8)
      debt.push({level:'low', category:'Navegabilidad', cost:'~2 días',
        text:`Profundidad máxima de ${maxDepth} niveles. El modelo mental del proyecto es costoso de mantener.`});
  }

  if (debt.length === 0)
    debt.push({level:'low', category:'General', cost:'—',
      text:'No se detectó deuda técnica significativa para el tipo de proyecto detectado.'});

  return debt;
}

// ── CONTEXT-AWARE SCORE ───────────────────
function computeScore(classification, baseData) {
  const { type } = classification;
  const { hasTests, hasReadme, hasCI, testRatio, bigFiles,
          rootFiles, dupCandidates, maxDepth, hasLicense,
          hasDocFolder, hasDocker, hasConfig, codeFiles } = baseData;

  let score = 50;

  if (type === 'ml') {
    if (hasReadme)                    score += 8;
    if (classification.hasDVC)        score += 12;
    if (classification.hasMLFlow)     score += 8;
    if (classification.hasMLScripts)  score += 6;
    if (hasTests)                     score += 8;
    if (hasConfig)                    score += 6;
    if (!hasReadme)                   score -= 8;
    if (!classification.hasDVC)       score -= 12;
    if (!classification.hasMLScripts && classification.notebookCount > 0) score -= 8;
    if (!hasTests)                    score -= 6;
  } else if (type === 'educational') {
    if (hasReadme)   score += 15;
    if (hasConfig)   score += 10;
    if (!hasReadme)  score -= 15;
    if (!hasConfig)  score -= 10;
  } else if (type === 'library') {
    if (hasTests)    score += 10;
    if (testRatio>=30) score += 8;
    if (hasCI)       score += 10;
    if (hasLicense)  score += 8;
    if (hasDocFolder) score += 8;
    if (!hasTests)   score -= 15;
    if (!hasCI)      score -= 10;
    if (!hasLicense) score -= 8;
  } else if (type === 'prototype') {
    if (hasReadme)   score += 15;
    if (hasConfig)   score += 8;
    if (!hasReadme)  score -= 10;
  } else {
    if (hasTests)    score += 12;  if (hasReadme)  score += 8;
    if (hasCI)       score += 8;   if (hasConfig)  score += 5;
    if (hasDocFolder) score += 5;  if (hasLicense) score += 4;
    if (hasDocker)   score += 3;
    if (rootFiles > 20) score -= 10;
    if (bigFiles.length > 5) score -= 8;
    if (!hasTests)   score -= 10;  if (!hasReadme)  score -= 8;
    if (!hasCI)      score -= 5;
    if (testRatio < 10 && codeFiles.length > 20) score -= 8;
    if (dupCandidates > 5) score -= 6;
    if (maxDepth > 8) score -= 4;
  }

  return Math.max(10, Math.min(95, score));
}

// ── MAINTAINABILITY BREAKDOWN ─────────────
function computeMaintainability(files, paths, classification, baseData) {
  const { hasTests, testRatio, bigFiles, dupCandidates,
          maxDepth, rootFiles, hasCI, hasDocFolder,
          hasReadme, codeFiles } = baseData;
  const { type } = classification;

  let complejidad = 80;
  if (maxDepth > 6)       complejidad -= 15;
  if (rootFiles > 15)     complejidad -= 15;
  if (bigFiles.length > 3) complejidad -= 20;
  if (dupCandidates > 5)  complejidad -= 15;
  complejidad = Math.max(10, Math.min(95, complejidad));

  let testabilidad = 30;
  if (hasTests)            testabilidad += 25;
  if (testRatio > 20)      testabilidad += 20;
  if (testRatio > 40)      testabilidad += 15;
  if (hasCI)               testabilidad += 10;
  testabilidad = Math.max(5, Math.min(95, testabilidad));

  let riesgo = 50;
  if (!hasTests)           riesgo += 20;
  if (!hasCI)              riesgo += 15;
  if (bigFiles.length > 0) riesgo += 15;
  if (!hasDocFolder && !hasReadme) riesgo += 10;
  if (type === 'ml' && !classification.hasDVC) riesgo += 15;
  riesgo = Math.max(10, Math.min(95, riesgo));

  let acoplamiento = 50;
  if (dupCandidates < 2)   acoplamiento += 20;
  if (maxDepth < 5)        acoplamiento += 15;
  if (dupCandidates > 5)   acoplamiento -= 20;
  acoplamiento = Math.max(10, Math.min(90, acoplamiento));

  return { complejidad, testabilidad, riesgo, acoplamiento };
}

// ── CONTEXT-AWARE RECOMMENDATIONS ────────
function computeRecs(files, paths, classification, baseData, debtItems) {
  const { type, notebookCount } = classification;
  const { hasTests, hasReadme, hasCI, testRatio, bigFiles, rootFiles, hasDocFolder, hasConfig } = baseData;
  const recs = [];

  if (type === 'ml') {
    if (!classification.hasDVC)
      recs.push(`Configura DVC (Data Version Control) para versionar datasets y modelos. Ejecuta: \`pip install dvc && dvc init\`. Conecta con tu storage (S3, GCS, local). Costo: 1-2 días, valor: reproducibilidad total de experimentos.`);
    if (notebookCount > 0 && !classification.hasMLScripts)
      recs.push(`Convierte los notebooks críticos a módulos Python. Extrae funciones de preprocessing y evaluación a \`src/data.py\` y \`src/evaluate.py\`. Agrega tests sobre esas funciones con datasets sintéticos pequeños. Empieza por el notebook de mayor tamaño.`);
    if (!classification.hasMLFlow)
      recs.push(`Integra MLflow para tracking de experimentos: \`pip install mlflow\`. Con 5 líneas de código (\`mlflow.log_params\`, \`mlflow.log_metrics\`, \`mlflow.log_artifact\`) cada run quedará registrado y comparable.`);
    if (!paths.some(p=>p.includes('train/')||p.includes('test/')||p.includes('val/')))
      recs.push(`Define la separación train/val/test explícitamente en estructura de directorios o en un script \`src/split.py\` reproducible con semilla fija (\`random_state=42\`). Documenta la estrategia de split en el README.`);
    if (!hasTests)
      recs.push(`Implementa \`tests/test_data.py\` para validar contratos de datos (shapes, dtypes, rangos) y \`tests/test_model.py\` para verificar que el modelo no degrada más del 5% en datos de referencia.`);
    if (!hasConfig)
      recs.push(`Crea \`requirements.txt\` con versiones exactas (\`pip freeze > requirements.txt\`) o usa \`environment.yml\` para conda. Considera Poetry o uv para dependencias modernas.`);
    if (!classification.hasMLScripts && !paths.some(p=>p.includes('inference')))
      recs.push(`Crea un \`src/inference.py\` separado del código de entrenamiento. Define la interfaz de predicción como función pura: \`predict(input_data) -> output\`. Esto habilita serving sin reescritura.`);
  } else if (type === 'educational') {
    if (!hasReadme)
      recs.push(`Crea un README.md con: 1) Descripción del curso/tutorial, 2) Prerequisitos (nivel Python, matemáticas), 3) Lista ordenada de notebooks con descripción de una línea cada uno, 4) Instrucciones de instalación del entorno.`);
    if (!hasConfig)
      recs.push(`Agrega \`requirements.txt\` con las dependencias exactas. Considera agregar un notebook \`00_setup.ipynb\` que valide que el entorno está correctamente instalado.`);
    recs.push(`Agrega al inicio de cada notebook: objetivos de aprendizaje, prerequisitos, y al final: ejercicios de práctica y referencias. Esto 10x el valor pedagógico del material.`);
    recs.push(`Crea un notebook \`00_index.ipynb\` como punto de entrada con el mapa de aprendizaje, descripción de cada notebook, y tiempo estimado por sección.`);
  } else if (type === 'library') {
    if (!hasTests || testRatio < 30)
      recs.push(`Aumenta la cobertura de tests al 80%+ usando pytest. Prioriza tests de contratos públicos de la API. Configura \`pytest-cov\` y fija el umbral mínimo en CI para que los PRs no bajen la cobertura.`);
    if (!hasCI)
      recs.push(`Configura GitHub Actions con matriz de versiones de Python (3.9, 3.10, 3.11, 3.12). Ejecuta tests, linting (ruff/flake8) y verificación de tipos (mypy) en cada PR.`);
    if (!hasDocFolder)
      recs.push(`Genera documentación de API con Sphinx o MkDocs + mkdocstrings. Agrega docstrings a funciones públicas siguiendo el estilo Google o NumPy. Despliega en Read the Docs (gratis para proyectos open source).`);
    if (!paths.some(p=>p.toLowerCase().includes('changelog')))
      recs.push(`Crea CHANGELOG.md siguiendo el formato Keep a Changelog. Documenta cada versión con: Added, Changed, Deprecated, Removed, Fixed, Security.`);
  } else if (type === 'prototype') {
    if (!hasReadme)
      recs.push(`Agrega un README mínimo con: qué problema resuelve, cómo ejecutarlo en 3 comandos, y cuáles son los resultados esperados.`);
    recs.push(`Si este prototipo va a producción, define ahora el criterio de éxito técnico (cobertura mínima de tests, SLA, performance) antes de que la deuda se solidifique.`);
  } else {
    if (!hasTests || testRatio < 20)
      recs.push(`Implementa tests unitarios para los módulos de mayor riesgo primero (lógica de negocio crítica, transformaciones de datos). Usa pytest. Objetivo inicial: 40% de cobertura en 4 semanas. No empieces por los endpoints — empieza por las funciones puras.`);
    if (!hasCI)
      recs.push(`Configura GitHub Actions con: 1) lint (ruff/eslint), 2) tests, 3) type check. Tiempo estimado: 4 horas. ROI inmediato: cada PR tiene validación automática antes del code review.`);
    if (!hasReadme)
      recs.push(`Crea README con: descripción del sistema, arquitectura en un diagrama simple (Mermaid), guía de instalación local, y guía de contribución.`);
    if (bigFiles.length > 0)
      recs.push(`Descompón los ${bigFiles.length} archivos pesados. Ningún módulo debería superar 300-400 líneas. Si un archivo tiene más, mezcla responsabilidades — aplica Single Responsibility Principle.`);
    if (rootFiles > 15)
      recs.push(`Reorganiza el directorio raíz: agrupa en \`src/\`, \`config/\`, \`scripts/\`, \`tests/\`. El directorio raíz debería tener solo archivos de configuración del proyecto (README, package.json, Dockerfile).`);
    if (!hasDocFolder)
      recs.push(`Crea \`docs/adr/\` para Architecture Decision Records (ADRs). Documenta las 3 decisiones técnicas más importantes ya tomadas. Costo: 2 horas. Valor: cualquier developer nuevo entiende el "por qué" del sistema.`);
  }

  if (recs.length === 0)
    recs.push('El proyecto muestra buenas prácticas para su tipo. Considera documentar las decisiones de arquitectura para facilitar el onboarding de nuevos colaboradores.');

  return recs.slice(0, 6);
}

// ── CONTEXT-AWARE CHECKS ──────────────────
function computeChecks(classification, baseData, paths) {
  const { type } = classification;
  const { hasTests, hasReadme, hasCI, hasConfig, hasDocFolder, hasDocker, hasLicense } = baseData;

  if (type === 'ml') {
    return [
      [hasReadme,                          'README con instrucciones de ejecución'],
      [hasConfig,                          'Dependencias fijas (requirements/environment)'],
      [classification.hasDVC || false,     'Versionado de datos (DVC, LakeFS)'],
      [classification.hasMLFlow || false,  'Tracking de experimentos (MLflow, W&B)'],
      [classification.hasMLScripts || false, 'Scripts Python separados de notebooks'],
      [hasTests,                           'Tests de datos y modelo'],
      [paths.some(p=>p.includes('inference')||p.includes('serve')), 'Pipeline de inferencia'],
      [hasCI,                              'Pipeline CI/CD'],
    ];
  } else if (type === 'educational') {
    return [
      [hasReadme,                                          'README con índice del contenido'],
      [hasConfig,                                          'Archivo de dependencias'],
      [classification.notebookCount > 0,                  'Notebooks presentes'],
      [paths.some(p=>p.includes('solution')||p.includes('answer')), 'Soluciones de referencia'],
      [paths.some(p=>p.includes('exercise')||p.includes('homework')), 'Ejercicios prácticos'],
      [hasDocFolder,                                       'Documentación adicional'],
    ];
  } else if (type === 'library') {
    return [
      [hasTests,                                          'Suite de tests'],
      [hasReadme,                                          'README con ejemplos de uso'],
      [hasCI,                                              'Pipeline CI en múltiples versiones'],
      [hasLicense,                                         'Licencia explícita'],
      [hasDocFolder || paths.some(p=>p.includes('sphinx')||p.includes('mkdocs')), 'Documentación de API'],
      [paths.some(p=>p.toLowerCase().includes('changelog')), 'CHANGELOG versionado'],
      [hasConfig,                                          'Setup de paquete (setup.py/pyproject.toml)'],
    ];
  } else {
    return [
      [hasTests,    'Tests automatizados'],
      [hasReadme,   'Documentación README'],
      [hasCI,       'Pipeline CI/CD'],
      [hasConfig,   'Gestión de dependencias'],
      [hasDocFolder,'Directorio de documentación'],
      [hasDocker,   'Containerización (Docker)'],
      [hasLicense,  'Licencia de uso'],
    ];
  }
}

function analyzeTree(items, meta) {
  const files = items.filter(i => i.type === 'blob');
  const dirs  = items.filter(i => i.type === 'tree');
  const paths = items.map(i => i.path.toLowerCase());

  const extCount = {};
  for (const f of files) {
    const ext  = (f.path.split('.').pop()||'').toLowerCase();
    const lang = LANG_MAP[ext];
    if (lang) extCount[lang] = (extCount[lang]||0)+1;
  }
  const totalLang = Object.values(extCount).reduce((a,b)=>a+b,0)||1;
  const languages = Object.fromEntries(
    Object.entries(extCount).sort((a,b)=>b[1]-a[1]).slice(0,7)
      .map(([l,c]) => [l, Math.round(c*100/totalLang)])
  );

  const codeFiles  = files.filter(f => CODE_EXT.has((f.path.split('.').pop()||'').toLowerCase()));
  const testFiles  = files.filter(f => TEST_PAT.some(p => f.path.toLowerCase().includes(p)));
  const testRatio  = codeFiles.length > 0 ? Math.round(testFiles.length*100/codeFiles.length) : 0;
  const hasTests   = paths.some(p => TEST_PAT.some(t => p.includes(t)));
  const hasReadme  = paths.some(p => p==='readme'||p==='readme.md'||p==='readme.txt');
  const hasCI      = paths.some(p => CI_PAT.some(c => p.includes(c)));
  const hasConfig  = paths.some(p => CFG_FILES.some(c => p===c||p.endsWith('/'+c)));
  const hasDocFolder = paths.some(p => p.startsWith('docs/')||p==='docs');
  const hasDocker  = paths.some(p => p.includes('dockerfile')||p.includes('docker-compose'));
  const hasLicense = paths.some(p => p.includes('license'));
  const topFiles   = files.filter(f=>(f.size||0)>0).sort((a,b)=>(b.size||0)-(a.size||0)).slice(0,8)
    .map(f => ({ name: f.path.includes('/')?f.path.split('/').pop()+' · /'+f.path.split('/').slice(0,-1).join('/'):f.path, size: Math.round((f.size||0)/1024*10)/10 }));
  const rootDirsMap = {};
  for (const f of files) { const p=f.path.split('/'); if(p.length>1) rootDirsMap[p[0]]=(rootDirsMap[p[0]]||0)+1; }
  const topDirs    = Object.entries(rootDirsMap).sort((a,b)=>b[1]-a[1]).slice(0,8);
  const bigFiles   = files.filter(f=>(f.size||0)>100000);
  const rootFiles  = files.filter(f=>!f.path.includes('/')).length;
  const maxDepth   = Math.max(...files.map(f=>f.path.split('/').length-1),0);
  const nameCount  = {};
  for (const f of files) { const n=f.path.split('/').pop().toLowerCase(); if(CODE_EXT.has(n.split('.').pop()||'')) nameCount[n]=(nameCount[n]||0)+1; }
  const dupCandidates = Object.values(nameCount).filter(c=>c>2).length;
  const totalSize  = Math.round(files.reduce((a,f)=>a+(f.size||0),0)/1024);

  const baseData = { hasTests, hasReadme, hasCI, hasConfig, hasDocFolder, hasDocker, hasLicense,
    testRatio, bigFiles, rootFiles, maxDepth, dupCandidates, codeFiles: codeFiles.length,
    hasDVC: paths.some(p=>p.includes('.dvc')||p==='dvc.yaml'), hasMLFlow: paths.some(p=>p.includes('mlflow')||p.includes('mlruns')) };

  const classification = classifyRepo(files, paths, languages);
  const score           = computeScore(classification, baseData);
  const debtItems       = computeDebt(files, paths, classification, baseData);
  const recs            = computeRecs(files, paths, classification, baseData, debtItems);
  const checks          = computeChecks(classification, baseData, paths);
  const maintainability = computeMaintainability(files, paths, classification, baseData);

  return {
    totalFiles: files.length, codeFiles: codeFiles.length, directories: dirs.length,
    languagesCount: Object.keys(languages).length, languages, topFiles, topDirs,
    hasTests, hasReadme, hasCI, hasConfig, hasDocFolder, hasDocker, hasLicense,
    rootFiles, bigFiles: bigFiles.length, testRatio, maxDepth, dupCandidates,
    score, debtItems, recs, checks, maintainability,
    classification,
    tipo: classification.label,
    meta, testFiles: testFiles.length, totalSize,
  };
}

// ══════════════════════════════════════════
// APRENDIZAJE ACTIVO
// ══════════════════════════════════════════
function getActiveLearningInsights(data, repoName) {
  const mem = loadMemory().filter(m => m.repoName !== repoName);
  const insights = [];

  if (mem.length === 0) {
    insights.push('Este es el <b>primer repositorio analizado</b>. Titania está construyendo su base de conocimiento.');
    return insights;
  }

  const avgScore = Math.round(mem.map(m => m.score).reduce((a,b) => a+b, 0) / mem.length);
  const diff = data.score - avgScore;
  if (diff > 10) insights.push(`Este repositorio tiene un score de <b>${data.score}</b>, <b style="color:var(--grn)">${diff} puntos por encima</b> del promedio de tu historial (${avgScore}).`);
  else if (diff < -10) insights.push(`Este repositorio tiene un score de <b>${data.score}</b>, <b style="color:var(--red)">${Math.abs(diff)} puntos por debajo</b> del promedio de tu historial (${avgScore}).`);
  else insights.push(`El score de este repositorio (<b>${data.score}</b>) es <b style="color:var(--amb)">similar al promedio</b> de tu historial (${avgScore}).`);

  const noTests = mem.filter(m => !m.hasTests).length;
  if (!data.hasTests && noTests > 0) insights.push(`<b style="color:var(--red)">${noTests + 1} de ${mem.length + 1}</b> repositorios en tu historial carecen de tests — patrón recurrente detectado.`);
  else if (data.hasTests && noTests > mem.length / 2) insights.push(`Este repositorio <b style="color:var(--grn)">sí tiene tests</b>, a diferencia de la mayoría en tu historial.`);

  const topLangs = Object.keys(data.languages);
  const similar  = mem.filter(m => Object.keys(m.languages||{}).some(l => topLangs.includes(l)));
  if (similar.length > 0) insights.push(`Titania encontró <b>${similar.length}</b> repositorios similares en tu historial que comparten lenguajes (${topLangs.slice(0,2).join(', ')}).`);

  const prevAnalysis = mem.find(m => m.repoName === repoName);
  if (prevAnalysis) {
    const scoreDiff = data.score - prevAnalysis.score;
    insights.push(`Análisis previo de este repo: score <b>${prevAnalysis.score}</b> → ahora <b>${data.score}</b> (${scoreDiff >= 0 ? '+' : ''}${scoreDiff}).`);
  }

  return insights.slice(0, 4);
}

// ══════════════════════════════════════════
// COMPARISON WITH MEMORY
// ══════════════════════════════════════════
function compareWithMemory(data, repoName) {
  const mem = loadMemory().filter(m => m.repoName !== repoName);
  if (mem.length < 1) return null;
  const avgScore = Math.round(mem.map(m => m.score).reduce((a,b)=>a+b,0)/mem.length);
  const avgTests = Math.round(mem.map(m => m.testRatio||0).reduce((a,b)=>a+b,0)/mem.length);
  const avgFiles = Math.round(mem.map(m => m.totalFiles||0).reduce((a,b)=>a+b,0)/mem.length);
  const similar  = mem.filter(m => Object.keys(m.languages||{}).some(l => Object.keys(data.languages).includes(l)));
  return { avgScore, avgTests, avgFiles, totalCompared: mem.length, similar: similar.length };
}

// ══════════════════════════════════════════
// SCORE HELPERS
// ══════════════════════════════════════════
function scoreClass(n){ return n>=65?'g':n>=45?'w':'r'; }
function scoreLabel(n){ return n>=80?'Excelente':n>=65?'Bueno':n>=45?'Moderado':n>=30?'Deficiente':'Crítico'; }
function barColor(n)  { return n>=65?'var(--grn)':n>=45?'var(--amb)':'var(--red)'; }
function posColor(n)  { return n>=65?'var(--grn)':n>=45?'var(--amb)':'var(--red)'; }

// ══════════════════════════════════════════
// v0.5 — BENCHMARKING
// ══════════════════════════════════════════
function computeBenchmarks(data, repoName) {
  const mem = loadMemory().filter(m => m.repoName !== repoName);
  if (mem.length < 2) return null;
  const pct = (arr, val) => Math.round(arr.filter(x => x < val).length / arr.length * 100);
  const scores = mem.map(m => m.score || 0);
  const tests  = mem.map(m => m.testRatio || 0);
  const debts  = mem.map(m => (m.debtItems||[]).filter(d=>d.level==='high').length);
  const sameType     = mem.filter(m => m.classification?.type === data.classification?.type);
  const typeScorePct = sameType.length >= 2
    ? pct(sameType.map(m => m.score||0), data.score) : null;
  return {
    scorePct:      pct(scores, data.score),
    testPct:       pct(tests,  data.testRatio || 0),
    debtPct:       100 - pct(debts, (data.debtItems||[]).filter(d=>d.level==='high').length),
    typeScorePct,
    total:         mem.length,
    sameTypeCount: sameType.length,
    avgScore:      Math.round(scores.reduce((a,b)=>a+b,0)/scores.length),
    avgTests:      Math.round(tests.reduce((a,b)=>a+b,0)/tests.length),
    bestScore:     Math.max(...scores),
  };
}

// ══════════════════════════════════════════
// v0.5 — HOTSPOTS
// ══════════════════════════════════════════
function computeHotspots(s) {
  const items    = [];
  const topFiles = s.topFiles || [];
  const topDirs  = s.topDirs  || [];
  topFiles.forEach(f => {
    if (f.size > 50) {
      const risk   = f.size > 200 ? 'high' : f.size > 100 ? 'med' : 'low';
      const impact = f.size > 200
        ? 'Módulo crítico — alto costo de cambio, difícil de testear aislado'
        : 'Archivo grande — probable mezcla de responsabilidades';
      items.push({ name: f.name, size: f.size + ' KB', risk, impact, type: 'file' });
    }
  });
  topDirs.slice(0, 3).forEach(([dir, count]) => {
    if (count > 30) {
      items.push({
        name: '/' + dir, size: count + ' archivos',
        risk: count > 80 ? 'high' : 'med',
        impact: `${count} archivos en un directorio — posible monolito sin separación clara`,
        type: 'dir'
      });
    }
  });
  const total = s.totalFiles || 1;
  const top3  = topDirs.slice(0,3).reduce((a,[,c])=>a+c, 0);
  return { items: items.slice(0, 6), concentration: Math.round(top3 / total * 100) };
}

// ══════════════════════════════════════════
// v0.5 — IMPACTO DE NEGOCIO
// ══════════════════════════════════════════
function getBusinessImpact(debtItems) {
  const map = {
    'Testabilidad':     { time: '2–4× más lento en features nuevas',          money: 'Cada bug en prod cuesta ~10× más que en dev' },
    'Documentación':    { time: '+2–3 semanas onboarding por developer',       money: 'Developer senior × 3 semanas = costo de contratar' },
    'Automatización':   { time: 'Cada deploy manual = 2–4h de riesgo humano',  money: 'Un incidente evitable puede costar días de eng' },
    'Complejidad':      { time: 'Features nuevas tardan 3× más',               money: 'Velocidad de equipo reducida permanentemente' },
    'Reproducibilidad': { time: 'Experimento irrepetible = semanas perdidas',  money: 'Decisiones de negocio basadas en datos inválidos' },
    'Data Leakage':     { time: 'Modelo inválido desde el inicio',             money: 'Todo el training debe rehacerse' },
    'Confiabilidad':    { time: 'Breaking changes silenciosas por versión',    money: 'Usuarios pierden confianza en la librería' },
    'Versionado':       { time: 'Usuarios no saben qué cambió',                money: 'Más issues de soporte, menor adopción' },
    'DRY':              { time: 'Bug duplicado = 2× el trabajo de fix',        money: 'Divergencia silenciosa genera incidentes en prod' },
  };
  return debtItems
    .filter(d => d.level === 'high' && map[d.category])
    .map(d => ({ category: d.category, ...map[d.category] }));
}

// ══════════════════════════════════════════
// v0.5 — HTML RENDERS
// ══════════════════════════════════════════
function renderBenchmarkHTML(bm) {
  if (!bm) return '';
  const bar   = (p, c) => `<div style="height:3px;background:var(--b2);margin:4px 0 2px"><div style="height:3px;background:${c};width:${p}%"></div></div>`;
  const color = p => p >= 65 ? 'var(--grn)' : p >= 40 ? 'var(--amb)' : 'var(--red)';
  const label = p => p >= 75 ? `top ${100-p}%` : p >= 50 ? 'mitad superior' : p >= 25 ? 'mitad inferior' : `bottom ${p}%`;
  const typeRow = bm.typeScorePct !== null && bm.sameTypeCount >= 2
    ? `<div class="cmp-row"><span class="cmp-key">Vs mismo tipo (${bm.sameTypeCount} repos)</span>
       <span class="cmp-val" style="color:${color(bm.typeScorePct)}">Supera al ${bm.typeScorePct}% · ${label(bm.typeScorePct)}</span></div>` : '';
  return `
    <div class="card fu" style="border-color:rgba(155,122,232,.2)">
      <div class="ch" style="background:rgba(155,122,232,.04)">
        <span class="chlbl" style="color:var(--pur)">◈ Benchmarking — ${bm.total} repos en historial</span>
      </div>
      <div class="cb">
        <div style="padding:10px 0;border-bottom:1px solid var(--b1)">
          <div style="display:flex;justify-content:space-between">
            <span style="font-size:10px;color:var(--txd)">Score de salud</span>
            <span style="font-size:11px;color:${color(bm.scorePct)}">Supera al ${bm.scorePct}% · ${label(bm.scorePct)}</span>
          </div>
          ${bar(bm.scorePct, color(bm.scorePct))}
          <span style="font-size:8px;color:var(--txd)">Promedio: ${bm.avgScore} · Mejor: ${bm.bestScore}</span>
        </div>
        <div style="padding:10px 0;border-bottom:1px solid var(--b1)">
          <div style="display:flex;justify-content:space-between">
            <span style="font-size:10px;color:var(--txd)">Cobertura tests</span>
            <span style="font-size:11px;color:${color(bm.testPct)}">Supera al ${bm.testPct}% · ${label(bm.testPct)}</span>
          </div>
          ${bar(bm.testPct, color(bm.testPct))}
          <span style="font-size:8px;color:var(--txd)">Promedio historial: ${bm.avgTests}%</span>
        </div>
        <div style="padding:10px 0;border-bottom:1px solid var(--b1)">
          <div style="display:flex;justify-content:space-between">
            <span style="font-size:10px;color:var(--txd)">Salud de deuda</span>
            <span style="font-size:11px;color:${color(bm.debtPct)}">Mejor que el ${bm.debtPct}% en deuda alta</span>
          </div>
          ${bar(bm.debtPct, color(bm.debtPct))}
        </div>
        ${typeRow}
      </div>
    </div>`;
}

function renderHotspotsHTML(hs) {
  if (!hs || hs.items.length === 0) return '';
  const colors = { high:'var(--red)', med:'var(--amb)', low:'var(--grn)' };
  const labels = { high:'⬥ RIESGO ALTO', med:'⬥ RIESGO MEDIO', low:'⬥ RIESGO BAJO' };
  const concMsg = hs.concentration >= 70
    ? `⚠ El <b style="color:var(--red)">${hs.concentration}%</b> de archivos está en 3 directorios — riesgo de monolito.`
    : `${hs.concentration}% de archivos concentrado en los 3 directorios principales.`;
  const items = hs.items.map(h => `
    <div class="db ${h.risk}" style="margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;margin-bottom:4px">
        <span class="ds" style="color:${colors[h.risk]}">${labels[h.risk]} · ${h.type==='dir'?'DIR':'ARCHIVO'}</span>
        <span style="font-size:9px;color:var(--txd)">${h.size}</span>
      </div>
      <div style="font-size:11px;color:var(--txh);margin-bottom:3px">${h.name}</div>
      <div class="dt">${h.impact}</div>
    </div>`).join('');
  return `
    <div class="card fu" style="border-color:rgba(217,72,72,.15)">
      <div class="ch">
        <span class="chlbl" style="color:var(--red)">⬥ Zonas Calientes — Concentración de Riesgo</span>
        <span class="chnum">${hs.items.length}</span>
      </div>
      <div class="cb">
        <div style="font-size:11px;color:var(--txt);padding:8px 0 14px;line-height:1.7;border-bottom:1px solid var(--b1);margin-bottom:14px">${concMsg}</div>
        ${items}
      </div>
    </div>`;
}

function renderBusinessImpactHTML(impacts) {
  if (!impacts || impacts.length === 0) return '';
  const rows = impacts.map(imp => `
    <div style="padding:12px 0;border-bottom:1px solid var(--b1)">
      <div style="font-size:9px;letter-spacing:.35em;text-transform:uppercase;color:var(--red);margin-bottom:6px">${imp.category}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <div style="background:var(--bg3);padding:10px 12px">
          <div style="font-size:8px;letter-spacing:.3em;text-transform:uppercase;color:var(--txd);margin-bottom:4px">Tiempo</div>
          <div style="font-size:11px;color:var(--txt);line-height:1.5">${imp.time}</div>
        </div>
        <div style="background:var(--bg3);padding:10px 12px">
          <div style="font-size:8px;letter-spacing:.3em;text-transform:uppercase;color:var(--txd);margin-bottom:4px">Costo real</div>
          <div style="font-size:11px;color:var(--txt);line-height:1.5">${imp.money}</div>
        </div>
      </div>
    </div>`).join('');
  return `
    <div class="card fu" style="border-color:rgba(212,136,40,.2)">
      <div class="ch" style="background:rgba(212,136,40,.04)">
        <span class="chlbl" style="color:var(--amb)">⬥ Deuda → Impacto de Negocio</span>
        <span class="chnum">${impacts.length}</span>
      </div>
      <div class="cb">${rows}</div>
    </div>`;
}

// ══════════════════════════════════════════
// RENDER SINGLE RESULT
// ══════════════════════════════════════════
function renderResults(s, repoName, fromMemory) {
  const cmp  = compareWithMemory(s, repoName);
  const bc   = barColor(s.score);
  const meta = s.meta || {};
  const alInsights = getActiveLearningInsights(s, repoName);
  const bm   = computeBenchmarks(s, repoName);
  const hs   = computeHotspots(s);
  const bimp = getBusinessImpact(s.debtItems || []);
  const cls  = s.classification || { type:'production', label:'Aplicación de Producción', icon:'◼', contextLabel:'Modo: Diagnóstico de Producción' };
  const mnt  = s.maintainability || { complejidad:50, testabilidad:30, riesgo:60, acoplamiento:50 };

  const typeColors = { ml:'var(--pur)', educational:'var(--blue)', library:'var(--gold)', prototype:'var(--amb)', microservice:'var(--blue)', production:'var(--grn)' };
  const clsColor = typeColors[cls.type] || 'var(--txd)';
  const classificationHTML = `
    <div class="card fu" style="border-color:${clsColor.replace('var(','').replace(')','').includes('--')?clsColor:'#333'}22">
      <div class="ch" style="background:rgba(0,0,0,.2)">
        <span class="chlbl" style="color:${clsColor}">${cls.icon || '◆'} ${cls.contextLabel || 'Diagnóstico'}</span>
        <span style="font-size:10px;color:var(--txd)">${cls.label}</span>
      </div>
      <div class="cb">
        ${cls.type==='ml' ? `
          <div class="sr"><span class="sk">Notebooks</span><span class="sv">${cls.notebookCount} detectados</span></div>
          <div class="sr"><span class="sk">Data DVC</span><span class="sv" style="color:${cls.hasDVC?'var(--grn)':'var(--red)'}">${cls.hasDVC?'✓ Configurado':'✗ No configurado — riesgo de irreproducibilidad'}</span></div>
          <div class="sr"><span class="sk">Experiments</span><span class="sv" style="color:${cls.hasMLFlow?'var(--grn)':'var(--amb)'}">${cls.hasMLFlow?'✓ MLflow/W&B detectado':'✗ Sin tracking de experimentos'}</span></div>
          <div class="sr"><span class="sk">Scripts</span><span class="sv" style="color:${cls.hasMLScripts?'var(--grn)':'var(--red)'}">${cls.hasMLScripts?'✓ Scripts Python presentes':'✗ Solo notebooks — no desplegable'}</span></div>
        ` : cls.type==='educational' ? `
          <div class="sr"><span class="sk">Notebooks</span><span class="sv">${cls.notebookCount} notebooks de aprendizaje</span></div>
          <div class="sr"><span class="sk">Nota</span><span class="sv" style="color:var(--blue)">Evaluado con criterios pedagógicos, no de producción</span></div>
        ` : `
          <div class="sr"><span class="sk">Evaluación</span><span class="sv">Criterios ajustados a ${cls.label.toLowerCase()}</span></div>
        `}
      </div>
    </div>`;

  const mntHTML = `
    <div class="card fu">
      <div class="ch"><span class="chlbl">Mantenibilidad del Sistema</span></div>
      <div class="cb">
        ${[
          ['Testabilidad', mnt.testabilidad, 'Capacidad de validar cambios sin romper el sistema'],
          ['Complejidad estructural', mnt.complejidad, 'Claridad de la arquitectura y separación de módulos'],
          ['Acoplamiento', mnt.acoplamiento, 'Independencia entre componentes del sistema'],
        ].map(([label, val, desc]) => `
          <div style="margin-bottom:16px">
            <div style="display:flex;justify-content:space-between;margin-bottom:5px">
              <span style="font-size:10px;color:var(--txt)">${label}</span>
              <span style="color:${val>=65?'var(--grn)':val>=40?'var(--amb)':'var(--red)'};font-family:'Cormorant',serif;font-size:16px;font-weight:700">${val}</span>
            </div>
            <div style="height:2px;background:var(--b2)"><div style="height:2px;background:${val>=65?'var(--grn)':val>=40?'var(--amb)':'var(--red)'};width:${val}%"></div></div>
            <div style="font-size:9px;color:var(--txd);margin-top:4px">${desc}</div>
          </div>`).join('')}
        <div style="padding:10px 12px;background:var(--bg3);border-left:2px solid ${mnt.riesgo>65?'var(--red)':mnt.riesgo>40?'var(--amb)':'var(--grn)'}">
          <div style="font-size:8px;letter-spacing:.35em;text-transform:uppercase;color:${mnt.riesgo>65?'var(--red)':mnt.riesgo>40?'var(--amb)':'var(--grn)'};margin-bottom:4px">Riesgo de cambio: ${mnt.riesgo}%</div>
          <div style="font-size:11px;color:var(--txt)">${mnt.riesgo>65?'Cada modificación es una apuesta. Se requiere inversión urgente en tests y documentación.':mnt.riesgo>40?'Cambios moderadamente riesgosos. Tests parciales dan algo de seguridad.':'Riesgo controlado. El sistema tiene mecanismos de validación.'}</div>
        </div>
      </div>
    </div>`;

  const contextChecks = (s.checks || []).map(([ok,lbl]) =>
    `<div class="ck"><span>${lbl}</span><span class="${ok?'ckok':'ckno'}">${ok?'✓ SÍ':'✗ NO'}</span></div>`).join('');

  const langs = Object.entries(s.languages).map(([l,p]) => `
    <div class="li"><div class="lr"><span class="ln">${l}</span><span class="lp">${p}%</span></div>
    <div class="lbg"><div class="lbf" style="width:${p}%"></div></div></div>`).join('') || '<div style="font-size:11px;color:var(--txd)">Sin archivos de código.</div>';

  const summary = [
    ['Clasificación', cls.label],
    ['Tests', s.hasTests ? `Sí — ${s.testFiles} archivos (${s.testRatio}% del código)` : 'No detectados'],
    ['CI/CD', s.hasCI ? 'Pipeline configurado' : 'Sin integración continua'],
    ['Docs', s.hasReadme ? (s.hasDocFolder ? 'README + /docs' : 'Solo README') : 'Sin documentación'],
    ['Profundidad', `${s.maxDepth} niveles máximo`],
    ['Archivos críticos', s.bigFiles > 0 ? `${s.bigFiles} archivos >100KB` : 'Ninguno detectado'],
  ].map(([k,v]) => `<div class="sr"><span class="sk">${k}</span><span class="sv">${v}</span></div>`).join('');

  const flist = s.topFiles.map(f => `<div class="fi"><span class="fn">${f.name}</span><span class="fs">${f.size} KB</span></div>`).join('') || '<div style="font-size:11px;color:var(--txd)">Sin datos.</div>';
  const dlist = s.topDirs.map(([d,c]) => `<div class="di"><span class="diic">▸</span><span class="din">/${d}</span><span class="dic">${c} archivos</span></div>`).join('') || '<div style="font-size:11px;color:var(--txd)">Estructura plana.</div>';

  const highCount = s.debtItems.filter(d=>d.level==='high').length;
  const medCount  = s.debtItems.filter(d=>d.level==='med').length;
  const debt = s.debtItems.map(d => `
    <div class="db ${d.level}">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
        <span class="ds">${d.level==='high'?'⬥ Alta prioridad':d.level==='med'?'⬥ Media prioridad':'⬥ Baja prioridad'}${d.category?' · '+d.category:''}</span>
        ${d.cost?`<span style="font-size:8px;color:var(--txd);letter-spacing:.2em">Costo estimado: ${d.cost}</span>`:''}
      </div>
      <div class="dt">${d.text}</div>
    </div>`).join('');

  const recs = s.recs.map((r,i) => `
    <div class="ri">
      <div class="rn">${String(i+1).padStart(2,'0')}</div>
      <div class="rt">${r}</div>
    </div>`).join('');

  let cmpHTML = '';
  if (cmp && cmp.totalCompared >= 1) {
    const scoreDiff = s.score - cmp.avgScore, testDiff = s.testRatio - cmp.avgTests;
    cmpHTML = `<div class="cmp-card fu">
      <div class="cmp-ch"><span class="cmp-lbl">Comparación con tu historial · ${cmp.totalCompared} proyectos</span></div>
      <div class="cmp-row"><span class="cmp-key">Score vs promedio</span><span class="cmp-val ${scoreDiff>0?'better':scoreDiff<0?'worse':'same'}">${s.score} vs ${cmp.avgScore} (${scoreDiff>0?'+':''}${scoreDiff})</span></div>
      <div class="cmp-row"><span class="cmp-key">Tests vs promedio</span><span class="cmp-val ${testDiff>0?'better':testDiff<0?'worse':'same'}">${s.testRatio}% vs ${cmp.avgTests}% (${testDiff>0?'+':''}${testDiff}%)</span></div>
      <div class="cmp-row"><span class="cmp-key">Archivos vs promedio</span><span class="cmp-val">${s.totalFiles} vs ${cmp.avgFiles} archivos</span></div>
      ${cmp.similar>0?`<div class="cmp-row"><span class="cmp-key">Proyectos similares</span><span class="cmp-val">${cmp.similar} en historial comparten lenguajes</span></div>`:''}
    </div>`;
  }

  const alHTML = alInsights.length > 0 ? `
    <div class="active-learn fu">
      <div class="al-head"><span class="al-lbl">Aprendizaje Activo de Titania</span><span class="al-icon">◈</span></div>
      <div class="al-body">${alInsights.map(t=>`<div class="al-insight"><span class="al-bullet">◆</span><span class="al-text">${t}</span></div>`).join('')}</div>
    </div>` : '';

  let metaExtras = '';
  if (meta.stars) metaExtras += `<span><div class="md"></div>★ ${meta.stars.toLocaleString()}</span>`;
  if (meta.created) metaExtras += `<span><div class="md"></div>Creado ${meta.created}</span>`;

  const learningBanner = !fromMemory
    ? `<div class="learn-banner fu"><div class="learn-dot"></div><div class="learn-banner-txt">Análisis guardado en memoria. Titania ha aprendido el patrón de este repositorio.</div></div>`
    : `<div class="learn-banner fu" style="border-color:rgba(74,158,224,.2);background:rgba(74,158,224,.05)"><div class="learn-dot" style="background:var(--blue)"></div><div class="learn-banner-txt" style="color:var(--blue)">Viendo análisis guardado en memoria.</div></div>`;

  document.getElementById('res').innerHTML = `
    <div class="rh fu">
      <div class="rname">${repoName}</div>
      <div class="rmeta">
        <span><div class="md"></div>${s.totalFiles} archivos</span>
        <span><div class="md"></div>${s.totalSize} KB</span>
        <span><div class="md"></div>${s.languagesCount} lenguajes</span>
        ${metaExtras}
      </div>
    </div>

    ${learningBanner}

    <div class="sg fu">
      <div class="si">
        <span class="sn ${scoreClass(s.score)}">${s.score}</span>
        <span class="sl">Salud del Sistema</span>
        <div class="hbw"><div class="hbb"><div class="hbf" style="width:${s.score}%;background:${bc}"></div></div>
        <div class="hlb"><span>Crítico</span><span>${scoreLabel(s.score)}</span><span>Óptimo</span></div></div>
      </div>
      <div class="si"><span class="sn ${s.testRatio>=30?'g':s.testRatio>=10?'w':'r'}">${s.testRatio}%</span><span class="sl">Cobertura Tests</span></div>
      <div class="si"><span class="sn ${highCount===0?'g':highCount<=2?'w':'r'}">${highCount}</span><span class="sl">Deuda Alta</span></div>
      <div class="si"><span class="sn">${medCount}</span><span class="sl">Deuda Media</span></div>
    </div>

    ${classificationHTML}
    ${alHTML}
    ${renderBenchmarkHTML(bm)}
    ${cmpHTML}
    ${mntHTML}
    ${renderHotspotsHTML(hs)}
    ${renderBusinessImpactHTML(bimp)}

    <div class="card fu">
      <div class="ch"><span class="chlbl">Verificaciones — ${cls.label}</span></div>
      <div class="cb">${contextChecks}</div>
    </div>

    <div class="card fu">
      <div class="ch"><span class="chlbl">Resumen del Sistema</span></div>
      <div class="cb">${summary}</div>
    </div>

    <div class="card fu">
      <div class="ch"><span class="chlbl">Distribución de Lenguajes</span></div>
      <div class="cb">${langs}</div>
    </div>

    <div class="card fu">
      <div class="ch"><span class="chlbl">Directorios Principales</span></div>
      <div class="cb">${dlist}</div>
    </div>

    <div class="card fu">
      <div class="ch"><span class="chlbl">Archivos más Pesados</span></div>
      <div class="cb">${flist}</div>
    </div>

    <div class="card fu">
      <div class="ch">
        <span class="chlbl">Deuda Técnica — ${cls.label}</span>
        <span class="chnum">${s.debtItems.length}</span>
      </div>
      <div class="cb">${debt}</div>
    </div>

    <div class="card fu">
      <div class="ch"><span class="chlbl">Recomendaciones Específicas</span></div>
      <div class="cb">${recs}</div>
    </div>

    <div class="dl-row">
      <button class="dbtn" onclick="downloadPDF()">↓ PDF / Imprimir</button>
      <button class="dbtn" onclick="downloadTXT()">↓ Exportar Texto</button>
    </div>
    <button class="btn-new" onclick="newAnalysis()">← Nuevo Análisis</button>`;

  show('res');
}

// ══════════════════════════════════════════
// RENDER MULTI RESULTS
// ══════════════════════════════════════════
function renderMultiResults(results) {
  _multiResults = results;
  const successes = results.filter(r => r.status === 'ok');
  const errors    = results.filter(r => r.status === 'error');
  const sorted    = [...successes].sort((a,b) => b.data.score - a.data.score);

  document.getElementById('multi-rname').textContent =
    `${results.length} Repositorios Analizados`;
  document.getElementById('multi-rmeta').textContent =
    `${successes.length} exitosos · ${errors.length} errores · Análisis simultáneo completado`;

  const posClass = i => i === 0 ? 'gold' : i === 1 ? 'silver' : i === 2 ? 'bronze' : '';
  const rankGrid = document.getElementById('rank-grid');
  rankGrid.innerHTML = '';

  sorted.forEach((r, i) => {
    const col = posColor(r.data.score);
    const item = document.createElement('div');
    item.style.marginBottom = '2px';
    item.innerHTML = `
      <div class="rank-item" onclick="toggleDetail(${i})">
        <div class="rank-pos ${posClass(i)}">${i+1}</div>
        <div class="rank-info">
          <div class="rank-repo">${r.repoName}</div>
          <div class="rank-detail">${r.data.totalFiles} archivos · ${Object.keys(r.data.languages)[0]||'—'} · ${r.data.hasTests?'✓ Tests':'✗ Sin tests'} · ${r.data.hasCI?'✓ CI/CD':'✗ Sin CI'}</div>
        </div>
        <div class="rank-score" style="color:${col}">${r.data.score}</div>
        <div class="rank-arrow">›</div>
      </div>
      <div class="detail-panel" id="detail-${i}">
        <div class="detail-inner" id="detail-inner-${i}"></div>
      </div>`;
    rankGrid.appendChild(item);
  });

  errors.forEach(r => {
    const item = document.createElement('div');
    item.style.marginBottom = '2px';
    item.innerHTML = `
      <div class="rank-item error">
        <div class="rank-pos">✗</div>
        <div class="rank-info">
          <div class="rank-repo">${r.repoName}</div>
          <div class="rank-detail" style="color:var(--red)">${r.error}</div>
        </div>
      </div>`;
    rankGrid.appendChild(item);
  });

  show('multi-res');
}

function toggleDetail(idx) {
  const panel = document.getElementById(`detail-${idx}`);
  const inner = document.getElementById(`detail-inner-${idx}`);
  const isOpen = panel.classList.contains('open');
  document.querySelectorAll('.detail-panel').forEach(p => p.classList.remove('open'));
  if (!isOpen) {
    panel.classList.add('open');
    if (inner.innerHTML === '') {
      const r = _multiResults.filter(r => r.status === 'ok').sort((a,b) => b.data.score - a.data.score)[idx];
      if (r) inner.innerHTML = buildMiniResult(r.data, r.repoName);
    }
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
}

function buildMiniResult(s, repoName) {
  const bc = barColor(s.score);
  const langs = Object.entries(s.languages).slice(0,5).map(([l,p]) => `
    <div class="li" style="margin-bottom:8px"><div class="lr"><span class="ln">${l}</span><span class="lp">${p}%</span></div>
    <div class="lbg"><div class="lbf" style="width:${p}%"></div></div></div>`).join('');
  const checks = [
    [s.hasTests,'Tests'],[s.hasReadme,'README'],
    [s.hasCI,'CI/CD'],[s.hasLicense,'Licencia'],
  ].map(([ok,lbl]) => `<div class="ck"><span>${lbl}</span><span class="${ok?'ckok':'ckno'}">${ok?'✓':'✗'}</span></div>`).join('');
  const debt = s.debtItems.filter(d=>d.level==='high').map(d => `
    <div class="db high" style="margin-bottom:6px"><span class="ds">⬥ Alta prioridad</span><div class="dt">${d.text}</div></div>`).join('');
  return `
    <div class="sg" style="margin-bottom:10px">
      <div class="si"><span class="sn ${scoreClass(s.score)}">${s.score}</span><span class="sl">Score</span>
        <div class="hbw"><div class="hbb"><div class="hbf" style="width:${s.score}%;background:${bc}"></div></div></div>
      </div>
      <div class="si"><span class="sn ${s.testRatio>=30?'g':s.testRatio>=10?'w':'r'}">${s.testRatio}%</span><span class="sl">Tests</span></div>
    </div>
    <div style="margin-bottom:10px"><div style="font-size:8px;letter-spacing:.4em;text-transform:uppercase;color:var(--txd);margin-bottom:8px">Lenguajes</div>${langs}</div>
    <div style="margin-bottom:10px">${checks}</div>
    ${debt ? `<div style="font-size:8px;letter-spacing:.4em;text-transform:uppercase;color:var(--red);margin-bottom:8px">Deuda Alta</div>${debt}` : ''}
    <button class="dbtn" style="width:100%;margin-top:8px" onclick="event.stopPropagation();viewFullResult('${repoName}')">Ver análisis completo →</button>`;
}

function viewFullResult(repoName) {
  const mem = loadMemory();
  const entry = mem.find(m => m.repoName === repoName);
  if (entry) { renderResults(entry, repoName, true); }
}

// ══════════════════════════════════════════
// MULTI-REPO STATUS GRID
// ══════════════════════════════════════════
function initMultiLoadUI(repos) {
  document.getElementById('multi-load-area').style.display = 'block';
  document.getElementById('multi-prog-fill').style.width = '0%';
  document.getElementById('lstep').textContent = `Analizando ${repos.length} repositorios en paralelo...`;
  document.getElementById('live-learn').style.display = 'none';
  const grid = document.getElementById('msr-grid');
  grid.innerHTML = repos.map((name, i) => `
    <div class="msr-card" id="msr-${i}">
      <div class="msr-idx">${i+1}</div>
      <div class="msr-info">
        <div class="msr-name">${name}</div>
        <div class="msr-status analyzing" id="msr-status-${i}">Analizando...</div>
      </div>
      <div class="msr-score" id="msr-score-${i}" style="color:var(--txd)">—</div>
    </div>`).join('');
}

function updateRepoStatus(idx, status, score, error) {
  const card   = document.getElementById(`msr-${idx}`);
  const st     = document.getElementById(`msr-status-${idx}`);
  const sc     = document.getElementById(`msr-score-${idx}`);
  if (!card) return;
  card.className = `msr-card ${status}`;
  if (status === 'done') {
    st.className = 'msr-status done'; st.textContent = 'Completado';
    sc.textContent = score; sc.style.color = posColor(score);
  } else if (status === 'error') {
    st.className = 'msr-status error'; st.textContent = error || 'Error';
    sc.textContent = '✗'; sc.style.color = 'var(--red)';
  }
}

function updateMultiProgress(done, total) {
  document.getElementById('multi-prog-fill').style.width = `${Math.round(done/total*100)}%`;
}

// ══════════════════════════════════════════
// MAIN FLOW
// ══════════════════════════════════════════
async function start() {
  const errEl = document.getElementById('ferr');
  errEl.style.display = 'none';
  const urls = [];
  for (let i = 0; i < repoCount; i++) {
    const inp = document.getElementById(`repo-url-${i}`);
    const url = (inp?.value || '').trim();
    if (url) urls.push(url);
  }
  if (urls.length === 0) { showErr('Introduce al menos una URL de repositorio.'); return; }
  const parsed = [];
  const seen   = new Set();
  for (const url of urls) {
    const gh = parseGH(url);
    if (!gh) { showErr(`URL inválida: ${url}`); return; }
    const key = `${gh.owner}/${gh.repo}`;
    if (!seen.has(key)) { seen.add(key); parsed.push({ ...gh, repoName: key }); }
  }
  document.getElementById('gbtn').disabled = true;
  if (parsed.length === 1) {
    await startSingle(parsed[0]);
  } else {
    await startMulti(parsed);
  }
}

async function startSingle({ owner, repo, repoName }) {
  show('load');
  document.getElementById('multi-load-area').style.display = 'none';
  startSteps();
  showLiveLearning(repoName);
  try {
    const [items, meta] = await Promise.all([getTree(owner, repo), getRepoMeta(owner, repo)]);
    if (!items.length) throw new Error('Repositorio vacío o no accesible.');
    updateLiveLearning('Archivos', items.filter(i => i.type==='blob').length + ' encontrados');
    updateLiveLearning('Estado', 'Analizando estructura...');
    const data     = analyzeTree(items, meta);
    data.repoName  = repoName;
    updateLiveLearning('Lenguajes', Object.keys(data.languages).slice(0,3).join(', '));
    updateLiveLearning('Score', data.score + '/100 — ' + scoreLabel(data.score));
    updateLiveLearning('Deuda', data.debtItems.length + ' items detectados');
    await new Promise(r => setTimeout(r, 800));
    saveToMemory(data);
    stopSteps();
    hideLiveLearning();
    renderResults(data, repoName, false);
  } catch(e) {
    stopSteps();
    hideLiveLearning();
    show('home');
    showErr(e.message || 'Error inesperado. Intenta de nuevo.');
    document.getElementById('gbtn').disabled = false;
  }
}

async function startMulti(repos) {
  show('load');
  document.getElementById('load-title').textContent = 'Análisis Simultáneo';
  initMultiLoadUI(repos.map(r => r.repoName));
  const llEl = document.getElementById('live-learn');
  llEl.style.display = 'block';
  addLLItem('Modo', 'Análisis paralelo activo');
  addLLItem('Repos', `${repos.length} repositorios en cola`);
  let done = 0;
  const results = [];
  const tasks = repos.map((r, idx) =>
    Promise.allSettled([getTree(r.owner, r.repo), getRepoMeta(r.owner, r.repo)])
      .then(([treeRes, metaRes]) => {
        if (treeRes.status === 'rejected') throw new Error(treeRes.reason?.message || 'Error al obtener árbol');
        const items = treeRes.value;
        const meta  = metaRes.status === 'fulfilled' ? metaRes.value : {};
        if (!items.length) throw new Error('Repositorio vacío');
        const data = analyzeTree(items, meta);
        data.repoName = r.repoName;
        saveToMemory(data);
        done++;
        updateRepoStatus(idx, 'done', data.score);
        updateMultiProgress(done, repos.length);
        updateLiveLearning(`Repo ${idx+1}`, `${r.repoName} — Score: ${data.score}`);
        results.push({ status: 'ok', repoName: r.repoName, data });
      })
      .catch(e => {
        done++;
        updateRepoStatus(idx, 'error', null, e.message);
        updateMultiProgress(done, repos.length);
        results.push({ status: 'error', repoName: r.repoName, error: e.message });
      })
  );
  await Promise.all(tasks);
  updateLiveLearning('Estado', 'Todos los análisis completados');
  await new Promise(r => setTimeout(r, 600));
  stopSteps();
  hideLiveLearning();
  document.getElementById('load-title').textContent = 'Analizando';
  document.getElementById('gbtn').disabled = false;
  if (results.filter(r => r.status === 'ok').length === 1) {
    const r = results.find(r => r.status === 'ok');
    renderResults(r.data, r.repoName, false);
  } else {
    renderMultiResults(results);
  }
}

// ══════════════════════════════════════════
// ERROR / NAV
// ══════════════════════════════════════════
function showErr(msg) {
  const e = document.getElementById('ferr');
  e.textContent = '⚠ ' + msg;
  e.style.display = 'block';
}
function newAnalysis() { goHome(); }

// ══════════════════════════════════════════
// DOWNLOAD
// ══════════════════════════════════════════
function downloadPDF() {
  const repoName = document.querySelector('.rname')?.textContent || 'repositorio';
  const w = window.open('', '_blank');
  if (!w) { alert('Permite ventanas emergentes para descargar'); return; }
  const now = new Date().toLocaleDateString('es-MX',{year:'numeric',month:'long',day:'numeric'});
  w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Titania — ${repoName}</title>
    <style>body{font-family:'Courier New',monospace;max-width:800px;margin:0 auto;padding:32px;font-size:12px;color:#111;line-height:1.6}h1{font-size:32px;font-weight:900}hr{border:none;border-top:2px solid #111;margin:20px 0}@media print{body{padding:16px}}</style>
  </head><body><h1>TITANIA</h1><p style="font-size:10px;color:#666;letter-spacing:.3em;text-transform:uppercase">Reporte de Análisis · ${repoName} · ${now}</p><hr>
    ${document.getElementById('res').innerText.replace(/←.*$/,'').trim().replace(/\n/g,'<br>')}
    <hr><p style="font-size:10px;color:#999">Generado por TITANIA v0.5 · ${now}</p>
  </body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 800);
}
function downloadTXT() {
  const repoName = document.querySelector('.rname')?.textContent || 'repositorio';
  const content  = document.getElementById('res')?.innerText || '';
  const now = new Date().toLocaleString('es-MX');
  const txt = `TITANIA — Reporte de Análisis\n${'='.repeat(50)}\nRepositorio: ${repoName}\nFecha: ${now}\n${'='.repeat(50)}\n\n${content}\n\n${'='.repeat(50)}\nGenerado por TITANIA v0.5`;
  const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'titania-' + repoName.replace('/','_') + '.txt';
  a.click();
  URL.revokeObjectURL(a.href);
}
function downloadMultiTXT() {
  const successes = _multiResults.filter(r => r.status === 'ok').sort((a,b) => b.data.score - a.data.score);
  const now = new Date().toLocaleString('es-MX');
  let txt = `TITANIA — Análisis Comparativo Simultáneo\n${'='.repeat(50)}\nFecha: ${now}\nTotal analizados: ${_multiResults.length}\n${'='.repeat(50)}\n\n`;
  txt += `RANKING POR SALUD DEL SISTEMA\n${'-'.repeat(40)}\n`;
  successes.forEach((r, i) => {
    txt += `\n${i+1}. ${r.repoName}\n   Score: ${r.data.score}/100 — ${scoreLabel(r.data.score)}\n   Tests: ${r.data.testRatio}% · CI/CD: ${r.data.hasCI?'Sí':'No'} · Archivos: ${r.data.totalFiles}\n   Lenguajes: ${Object.keys(r.data.languages).slice(0,3).join(', ')}\n   Deuda: ${r.data.debtItems.filter(d=>d.level==='high').length} alta, ${r.data.debtItems.filter(d=>d.level==='med').length} media\n`;
  });
  if (_multiResults.filter(r => r.status === 'error').length > 0) {
    txt += `\nERRORES\n${'-'.repeat(40)}\n`;
    _multiResults.filter(r => r.status === 'error').forEach(r => {
      txt += `✗ ${r.repoName}: ${r.error}\n`;
    });
  }
  txt += `\n${'='.repeat(50)}\nGenerado por TITANIA v0.5`;
  const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'titania-comparativa.txt';
  a.click();
  URL.revokeObjectURL(a.href);
}

// ══════════════════════════════════════════
// INIT
// ══════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  updateMemBadge();
  renderRepoInputs();
  const backBtn = document.getElementById('back-btn');
  if (backBtn) backBtn.style.display = 'none';
});
