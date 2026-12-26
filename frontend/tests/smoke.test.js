// frontend/tests/smoke.test.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const ts = require('typescript');

const requiredFiles = [
  'src/app/page.tsx',
  'src/app/layout.tsx',
  'src/app/error.tsx',
  'src/app/global-error.tsx',
  'src/app/dashboard/page.tsx',
  'src/app/landing/page.tsx',
  'src/app/login/page.tsx',
  'src/app/pay/page.tsx',
  'src/app/signup/page.tsx',
  'src/components/ClearbookPayCheckout.tsx',
  'src/components/ClearbookLogo.tsx',
  'src/components/NirvulWorkspace.tsx',
  'src/lib/api.ts',
  'src/lib/billingFormat.ts',
  'src/lib/currency.ts',
  'src/lib/currencyContext.tsx',
  'src/lib/themeContext.tsx',
  'src/lib/exportCsv.ts',
  'src/lib/useEscapeKey.ts',
  'src/lib/utils.ts',
  'src/components/ui/analytics-bento.tsx',
  'src/components/ui/hexui-login-3.tsx',
  'src/components/ui/fernly-project-dashboard.tsx',
  'src/components/ui/cited-answer-chat-input.tsx',
  'src/components/ui/skiper39.tsx',
  'src/components/ui/squishy-pricing.tsx',
  'src/components/ui/depot-order-button.tsx',
  'src/components/ui/input-modal.tsx',
  'src/components/ui/spinner-1.tsx',
  'src/components/ui/button-1.tsx',
  'src/components/ui/toast.tsx',
  'src/components/ui/loading-state.tsx',
  'src/sections/pricing/App.jsx',
  'src/sections/pricing/style.css',
  'src/sections/header-navigation/App.jsx',
  'src/sections/header-navigation/style.css',
  'src/sections/hero-and-customer-logos/App.jsx',
  'src/sections/hero-and-customer-logos/style.css',
  'src/sections/knowledge-capture-and/App.jsx',
  'src/sections/knowledge-capture-and/style.css',
  'src/sections/agent-automation/App.jsx',
  'src/sections/agent-automation/style.css',
  'src/sections/agent-use-cases/App.jsx',
  'src/sections/agent-use-cases/style.css',
  'src/sections/customer-testimonials/App.jsx',
  'src/sections/customer-testimonials/style.css',
  'src/sections/adoption-statistics/App.jsx',
  'src/sections/adoption-statistics/style.css',
  'src/sections/individual-subscription/App.jsx',
  'src/sections/individual-subscription/style.css',
  'src/sections/get-started/App.jsx',
  'src/sections/get-started/style.css',
  'src/sections/footer/App.jsx',
  'src/sections/footer/style.css',
  'src/components/NirvulAuthScreen.tsx',
  'src/components/DashboardBentoSection.tsx',
  'src/components/FernlyCommerceDashboard.tsx',
  'src/components/FernlyCalendarView.tsx',
  'src/components/AiAssistantView.tsx',
  'src/components/PosView.tsx',
  'src/components/ProductsView.tsx',
  'src/components/ReportsView.tsx',
  'src/components/SettlementsView.tsx',
  'src/components/ExpensesView.tsx',
  'src/components/IntegrationsView.tsx',
  'src/components/AdminConsoleView.tsx',
  'src/components/WhatsAppAssistantView.tsx',
  'src/components/TeamRolesView.tsx',
  'src/components/Sidebar.tsx',
  'src/components/Header.tsx'
];

const _moduleCache = new Map();
function loadTsModule(relPath) {
  const fullPath = path.resolve(__dirname, '..', relPath);
  if (_moduleCache.has(fullPath)) return _moduleCache.get(fullPath).exports;
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  _moduleCache.set(fullPath, mod);
  const dir = path.dirname(fullPath);
  const localRequire = (specifier) => {
    if (specifier.startsWith('.')) {
      const candidate = path.resolve(dir, specifier.endsWith('.ts') ? specifier : `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return loadTsModule(path.relative(path.resolve(__dirname, '..'), candidate));
      }
    }
    return require(specifier);
  };
  const fn = new Function('exports', 'require', 'module', transpiled.outputText);
  fn(mod.exports, localRequire, mod);
  return mod.exports;
}

let failed = 0;
console.log('Running frontend structure & unit verification tests...');

for (const file of requiredFiles) {
  const fullPath = path.join(__dirname, '..', file);
  if (fs.existsSync(fullPath)) {
    const stats = fs.statSync(fullPath);
    if (stats.size > 0) {
      console.log(`  ✓ Verified ${file} (${stats.size} bytes)`);
    } else {
      console.error(`  ✗ Empty file: ${file}`);
      failed++;
    }
  } else {
    console.error(`  ✗ Missing required file: ${file}`);
    failed++;
  }
}

// Execute unit assertions on real TypeScript utilities
try {
  const csvMod = loadTsModule('src/lib/exportCsv.ts');
  assert.strictEqual(csvMod.sanitizeCsvCell('=CMD("calc")'), '\'=CMD("calc")');
  assert.strictEqual(csvMod.sanitizeCsvCell('+1+2'), '\'+1+2');
  assert.strictEqual(csvMod.sanitizeCsvCell('-2*3'), '\'-2*3');
  assert.strictEqual(csvMod.sanitizeCsvCell('@SUM(A1:A2)'), '\'@SUM(A1:A2)');
  assert.strictEqual(csvMod.sanitizeCsvCell(-125), '-125');
  assert.strictEqual(csvMod.sanitizeCsvCell('Normal "Text"'), 'Normal "Text"');
  assert.strictEqual(csvMod.formatCsvField('a"b'), '"a""b"');
  assert.strictEqual(csvMod.formatTakaNumber(150000), '1,500');
  assert.strictEqual(csvMod.formatMoneyNumber(15555000, 'USD'), '155,550');
  assert.strictEqual(csvMod.formatMoneyNumber(15555000, 'BDT'), '1,55,550');
  console.log('  ✓ Passed exportCsv.ts CSV formula sanitization & formatting unit tests');

  const curMod = loadTsModule('src/lib/currency.ts');
  assert.strictEqual(curMod.formatMoney(0, 'USD'), '$0');
  assert.strictEqual(curMod.formatMoney(15555000, 'USD'), '$155,550');
  assert.strictEqual(curMod.formatMoney(15555050, 'EUR'), '€155,550.50');
  assert.strictEqual(curMod.formatMoney(15555000, 'BDT'), '৳1,55,550');
  assert.strictEqual(curMod.formatMoney(-13623800, 'USD'), '-$136,238');

  const apiMod = loadTsModule('src/lib/api.ts');
  assert.strictEqual(apiMod.formatTaka(0, 'BDT'), '৳0');
  assert.strictEqual(apiMod.formatTaka(15555000, 'BDT'), '৳1,55,550');
  assert.strictEqual(apiMod.formatTaka(-13623800, 'BDT'), '-৳1,36,238');
  assert.strictEqual(apiMod.formatMoney(12550, 'GBP'), '£125.50');
  console.log('  ✓ Passed universal money formatting & currency conversion unit tests');

  // Verify no banned alert/console/Tailwind v4 tokens remain in TSX files
  const badPattern = /\balert\(|console\.error|console\.warn|\bshadow-2xs\b|\bbackdrop-blur-xs\b|\bbackdrop-blur-2xs\b|\bpy-0\.2\b/;
  const srcRoot = path.join(__dirname, '..', 'src');
  const walkTsx = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) walkTsx(p);
      else if (p.endsWith('.tsx')) {
        const text = fs.readFileSync(p, 'utf8');
        const m = text.match(badPattern);
        if (m) throw new Error(`Disallowed token "${m[0]}" found in ${path.relative(srcRoot, p)}`);
      }
    }
  };
  walkTsx(srcRoot);
  console.log('  ✓ Verified zero alert(), console.error/warn, or invalid Tailwind v4 classes across all TSX files');
} catch (err) {
  console.error('  ✗ Frontend unit/lint assertion failed:', err.message);
  failed++;
}

if (failed > 0) {
  console.error(`Smoke & unit test failed: ${failed} check(s) failed.`);
  process.exit(1);
} else {
  console.log(`\nAll ${requiredFiles.length} critical frontend files and unit checks verified successfully!`);
  process.exit(0);
}
