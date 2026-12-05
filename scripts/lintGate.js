/**
 * Lint gate for CI (`npm run lint:gate`). `npm run lint` reports 6 accepted findings (CLAUDE.md → Linting): the
 * fetch-in-effect `react-hooks/set-state-in-effect` errors below. This script passes when the findings are exactly
 * those or fewer, and fails on any other finding — a new rule, a new file, or one more in a listed file.
 *
 * When one of the accepted findings is fixed, lower its count here (the script says so).
 */
import { ESLint } from "eslint";

const ACCEPTED_RULE = "react-hooks/set-state-in-effect";
const ACCEPTED = {
  "src/App.jsx": 1,
  "src/components/Matchup.jsx": 2,
  "src/components/Players.jsx": 2,
  "src/components/PlayerCardModal.jsx": 1,
};

const eslint = new ESLint();
const results = await eslint.lintFiles(["."]);
const root = process.cwd() + "/";

const problems = [];
const accepted = {};
for (const r of results) {
  const file = r.filePath.startsWith(root) ? r.filePath.slice(root.length) : r.filePath;
  for (const m of r.messages) {
    const where = `${file}:${m.line}:${m.column} ${m.ruleId || "(parse error)"} — ${m.message.split("\n")[0]}`;
    if (m.ruleId === ACCEPTED_RULE && ACCEPTED[file]) {
      accepted[file] = (accepted[file] || 0) + 1;
      if (accepted[file] > ACCEPTED[file]) problems.push(`${where}  (more than the ${ACCEPTED[file]} accepted in this file)`);
    } else {
      problems.push(where);
    }
  }
}

const total = Object.values(accepted).reduce((a, b) => a + b, 0);
console.log(`Accepted ${ACCEPTED_RULE} findings: ${total} (limit ${Object.values(ACCEPTED).reduce((a, b) => a + b, 0)}).`);
for (const [file, max] of Object.entries(ACCEPTED)) {
  if ((accepted[file] || 0) < max) {
    console.log(`Note: ${file} now has ${accepted[file] || 0} of ${max} accepted findings. Lower its count in scripts/lintGate.js.`);
  }
}
if (problems.length) {
  console.error(`\n❌ ${problems.length} new lint finding(s):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log("✅ Lint gate passed.");
