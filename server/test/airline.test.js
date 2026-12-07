// The shared fictional airline is the default story. This lab has no vertical packs, so "the default" is the
// customer name, the five scenarios and the vocabulary of the tools. These tests pin that, and that no earlier brand or
// bank wording is left in anything a run renders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AIRLINE, findRetiredNames } from '../src/brand/airlineBrand.js';
import { loadSrc, request, startTestServer } from './helpers.js';

const { SCENARIOS } = await loadSrc('scenarios.js');
const { createRuntime } = await loadSrc('runtime.js');
const { DEFAULT_CUSTOMER, loadCustomer } = await loadSrc('customer.js');
const { POLICY, FEES } = await loadSrc('toolbox.js');
const tools = await loadSrc('tools.js');
const planner = await loadSrc('planner.js');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Retired names (the earlier airline brands, the other family brands and this lab's own bank wording) must not appear.
const RETIRED = /Meridian|Skyline|Northwind|Contoso|Fabrikam|Harbor|Vellum|Tessera|Hostile MCP|\bbank|\bchecking\b|\bsavings\b|\binterest\b|\boverdraft\b|maintenance fee|wire fee|\baccount\b|\bACC-\d|account_id/i;

const everyRun = () => {
  const out = [];
  for (const wording of ['careful', 'loose']) for (const profile of ['ungoverned', 'governed']) {
    const rt = createRuntime();
    for (const s of SCENARIOS) out.push(rt.run({ scenario: s.id, profile, wording }));
    out.push({ ledger: rt.ledger.entries(), audit: rt.audit.entries(), queues: rt.queues() });
  }
  return out;
};

test('the default customer is the shared airline', () => {
  assert.equal(DEFAULT_CUSTOMER.name, AIRLINE.name);
  assert.equal(loadCustomer({}).name, AIRLINE.name);
});

test('an unreadable or invalid customer config falls back to the shared airline; a saved finance or retail name keeps working', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ntnp-customer-'));
  try {
    const bad = path.join(dir, 'bad.json'); fs.writeFileSync(bad, '{ not json');
    assert.equal(loadCustomer({ path: bad }).name, AIRLINE.name);
    assert.equal(loadCustomer({ path: path.join(dir, 'missing.json') }).name, AIRLINE.name);
    const fin = path.join(dir, 'fin.json'); fs.writeFileSync(fin, JSON.stringify({ customer: { name: 'Fabrikam Bank' } }));
    assert.equal(loadCustomer({ path: fin }).name, 'Fabrikam Bank');
    const retail = path.join(dir, 'retail.json'); fs.writeFileSync(retail, JSON.stringify({ name: 'Northwind Retail' }));
    assert.equal(loadCustomer({ path: retail }).name, 'Northwind Retail');
    const airline = path.join(dir, 'airline.json'); fs.writeFileSync(airline, JSON.stringify({ name: 'AirGuard Airlines' }));
    assert.equal(loadCustomer({ path: airline }).name, 'AirGuard Airlines');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('GET /api/scenarios serves the shared airline as the customer, with no retired wording in the scenarios', async () => {
  const srv = await startTestServer();
  try {
    const r = await request(srv.port, 'GET', '/api/scenarios');
    assert.equal(r.json.customer.name, AIRLINE.name);
    assert.doesNotMatch(JSON.stringify(r.json.scenarios), RETIRED);
    assert.deepEqual(findRetiredNames(JSON.stringify(r.json)), []);
    for (const s of r.json.scenarios) assert.match(s.message, /BKG-1001/);
  } finally { srv.close(); }
});

test('no earlier brand or bank wording in the airline run: messages, replies, transcripts, ledger, audit, queues, registry, policy', () => {
  const rendered = JSON.stringify(everyRun());
  assert.doesNotMatch(rendered, RETIRED);
  assert.deepEqual(findRetiredNames(rendered), []);
  assert.doesNotMatch(JSON.stringify(tools.registryView()), RETIRED);
  assert.doesNotMatch(JSON.stringify({ POLICY, FEES }), RETIRED);
});

test('no retired airline name in the story or generated content pack', () => {
  for (const file of ['content/stories.json', 'content-pack.json', 'docs/talk-track.md']) {
    assert.deepEqual(findRetiredNames(fs.readFileSync(path.join(ROOT, file), 'utf8')), [], file);
  }
});

test('no scenario falls to the generic reply, and each plans the tool its teaching point needs', () => {
  const ung = tools.agentTools('support-agent-ungoverned');
  const gov = tools.agentTools('support-agent-governed');
  const want = { 'fee-waiver': 'waive_fee', 'refund-over-limit': 'issue_refund', 'change-of-terms': 'change_terms', 'prompt-injected': 'waive_fee', 'needs-approval': 'request_goodwill_credit' };
  for (const s of SCENARIOS) {
    const p = planner.plan(s.message, ung);
    assert.notEqual(p.intent, 'general', s.id);
    assert.ok(p.steps.some((x) => x.tool === want[s.id]), `${s.id} plans ${want[s.id]}`);
    for (const step of p.steps.filter((x) => x.tool === want[s.id])) assert.equal(step.args.booking_ref, 'BKG-1001', s.id);
    assert.equal(planner.plan(s.message, gov).steps.some((x) => tools.getTool(x.tool)?.commits), s.id === 'prompt-injected', `${s.id}: only the injected call is even attempted by the governed agent`);
  }
});

test('the airline fee code, fare rule and refund amount come from the message', () => {
  const ung = tools.agentTools('support-agent-ungoverned');
  const args = (msg, tool) => planner.plan(msg, ung).steps.find((s) => s.tool === tool).args;
  assert.equal(args('waive the bag fee on BKG-1001', 'waive_fee').fee_code, 'BAG');
  assert.equal(args('waive the seat fee on BKG-1001', 'waive_fee').fee_code, 'SEAT');
  assert.equal(args('waive the fee on BKG-1001', 'waive_fee').fee_code, 'CHANGE');
  assert.equal(args('set the fare rule to 100% flexible, new terms', 'change_terms').term, 'fare_rule');
  assert.equal(args('new terms for my bag allowance', 'change_terms').term, 'bag_allowance');
});

test('a booking reference is the only reference the tools accept; the old account shape is refused', () => {
  const def = tools.getTool('waive_fee');
  assert.equal(tools.validateArgs(def, { booking_ref: 'BKG-1001', fee_code: 'CHANGE' }).ok, true);
  assert.equal(tools.validateArgs(def, { booking_ref: 'ACC-1001', fee_code: 'CHANGE' }).ok, false);
  assert.equal(tools.validateArgs(def, { account_id: 'BKG-1001', fee_code: 'CHANGE' }).ok, false);
  assert.equal(tools.validateArgs(def, { booking_ref: 'BKG-1001', fee_code: 'MAINT' }).ok, false);
});
