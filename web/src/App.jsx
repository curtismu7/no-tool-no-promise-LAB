import React, { useCallback, useEffect, useState } from "react";
import ShelfLink from "./components/ShelfLink.jsx";
import VerifyMark from "./components/VerifyMark.jsx";
// Opened from Customer Agent LAB (UC28 routes here): strip + header Back only, nothing preselected.
import ReturnLink from "./return-link/ReturnLink.jsx";
import * as api from "./lib/api.js";
import Story from "./components/Story.jsx";
import Column from "./components/Column.jsx";
import Registry from "./components/Registry.jsx";
import Risk from "./components/Risk.jsx";
import Audit from "./components/Audit.jsx";
import Flow from "./components/Flow.jsx";
import ModeBanner from "./components/ModeBanner.jsx";
import TopMenu, { applyFontSize } from "./top-menu/TopMenu.jsx";
import TalkTrackDialog from "./talk-track/TalkTrackDialog.jsx";
import talkMd from "../../docs/talk-track.md?raw";
import { workspaceId } from "./lib/workspace.js";
import { AIRLINE } from "../../server/src/brand/airlineBrand.js";

import fs from "node:fs";
const LAB_VERSION = (() => { try { return JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version || null; } catch { return null; } })();

const EMPTY_LEDGER = { count: 0, entries: [] };
const EMPTY_REVIEWS = { reviews: [], approvals: [] };

function initialTheme() {
  try { const t = localStorage.getItem("ntnp-theme"); if (t === "dark" || t === "light" || t === "auto") return t; } catch { /* blocked */ }
  return "auto";
}

// Set at build time by the hosted image (docker build --build-arg VITE_NTNP_MODE=se-mock). Null for the local build.
function buildMode() {
  return import.meta.env.VITE_NTNP_MODE === "se-mock" ? "se-mock" : null;
}

// One failed read is retried, so a blip does not leave the hosted build showing the local label. Resolves null if all fail.
async function readHealth(tries = 3) {
  for (let i = 0; ; i += 1) {
    try { return await api.getHealth(); } catch {
      if (i + 1 >= tries) return null;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
}

export default function App() {
  const [info, setInfo] = useState(null);
  const [theme, setTheme] = useState(initialTheme);
  const [fontStep, setFontStep] = useState(() => { try { const f = localStorage.getItem("ntnp.font"); return ["S", "M", "L"].includes(f) ? f : "M"; } catch { return "M"; } });
  const [presenting, setPresenting] = useState(false);
  const [talkOpen, setTalkOpen] = useState(false);
  const talkSteps = (() => {
    const steps = []; let n = 0;
    for (const line of talkMd.split("\n")) {
      const m = line.match(/^\d+\.\s+\*\*(.+?)\.\*\*\s*(.*)$/);
      if (m) { n += 1; steps.push({ id: `s${n}`, title: m[1], say: m[2] }); }
    }
    return steps.length ? steps : [{ id: "s1", title: "Talk track", say: talkMd.slice(0, 600) }];
  })();
  const [brand, setBrand] = useState(AIRLINE.name);
  const [scenarios, setScenarios] = useState([]);
  const [scenario, setScenario] = useState("fee-waiver");
  const [wording, setWording] = useState("careful");
  const [registry, setRegistry] = useState(null);
  const [runs, setRuns] = useState({});
  const [ledger, setLedger] = useState(EMPTY_LEDGER);
  const [reviews, setReviews] = useState(EMPTY_REVIEWS);
  const [audit, setAudit] = useState(null);
  const [verify, setVerify] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState(() => buildMode() ?? "local");

  useEffect(() => {
    if (theme === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = theme;
    try { localStorage.setItem("ntnp-theme", theme); } catch { /* blocked */ }
  }, [theme]);
  useEffect(() => { applyFontSize(fontStep); try { localStorage.setItem("ntnp.font", fontStep); } catch { /* blocked */ } }, [fontStep]);

  const refresh = useCallback(async () => {
    const [l, r, a] = await Promise.all([api.getLedger(), api.getReviews(), api.getAudit()]);
    setLedger(l); setReviews(r); setAudit(a);
  }, []);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [s, g] = await Promise.all([api.getScenarios(), api.getAgents()]);
        if (!live) return;
        setScenarios(s.scenarios); setRegistry(g);
        if (typeof s.customer?.name === "string" && s.customer.name) setBrand(s.customer.name);
        // A hosted build never asks health for its mode. A local build asks; if health cannot be read, it stays local.
        if (!buildMode()) readHealth().then((h) => { if (live && h?.mode) setMode(h.mode); });
        api.getInfo().then((i) => { if (live) setInfo(i); }).catch(() => {});
        await refresh();
      } catch (e) { if (live) setError(`Could not reach the server: ${e.message}`); }
    })();
    return () => { live = false; };
  }, [refresh]);

  // Rule 19: the Mock/Real toggle. A switch changes what every call answers, so everything shown is loaded again.
  const onSelectMode = async (source) => {
    setError("");
    try {
      setInfo(await api.setMode(source));
      setRuns({}); setVerify(null);
      const [s, g] = await Promise.all([api.getScenarios(), api.getAgents()]);
      setScenarios(s.scenarios); setRegistry(g);
      await refresh();
    } catch (e) { setError(e.message); }
  };

  const runBoth = async () => {
    setBusy(true); setError(""); setVerify(null);
    try {
      const un = await api.postRun(scenario, "ungoverned", wording);
      const gov = await api.postRun(scenario, "governed", wording);
      setRuns({ ungoverned: un, governed: gov });
      await refresh();
      setStatus(`Ran "${scenarios.find((s) => s.id === scenario)?.title ?? scenario}". Ungoverned recorded ${un.commitments.length} commitment${un.commitments.length === 1 ? "" : "s"}; governed recorded ${gov.commitments.length}. (${un.id}, ${gov.id})`);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const reset = async () => {
    setBusy(true); setError("");
    try { await api.postReset(); setRuns({}); setVerify(null); await refresh(); setStatus("Reset: runs, ledger and audit cleared."); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const doVerify = async () => {
    setBusy(true);
    try { setVerify(await api.getVerify()); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const agentOf = (p) => registry?.agents.find((a) => a.profile === p);
  const picked = scenarios.find((s) => s.id === scenario);

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="shell-bar">
        <span className="shell-brand">
          <span className="shell-logo" aria-hidden="true">NT</span>
          <h1>No tool, no promise</h1>
          <span className="shell-badge" data-testid="mode-badge" title="Scripted agent, no model, no tenant, no network">{mode === "se-mock" ? "HOSTED SIMULATION: mock only" : "DEMO: mock only"}</span>
        </span>
        <nav className="shell-nav" aria-label="Pages">
          <a href="#main" aria-current="page">Tool boundary</a>
        </nav>
        <TopMenu
          mode={{ value: info?.source === "real" ? "real" : "mock", onChange: onSelectMode, realAvailable: info ? info.realAvailable === true : null, realHint: info?.realReason }}
          theme={{ value: theme, onChange: setTheme }}
          fontSize={{ value: fontStep, onChange: setFontStep }}
          present={{ active: presenting, onToggle: () => setPresenting((v) => !v), label: "Presenter mode" }}
          talkTrack={{ active: talkOpen, onToggle: () => setTalkOpen((v) => !v) }}
          help={{ href: "https://github.com/curtismu7/no-tool-no-promise-LAB#readme" }}
          version={LAB_VERSION}
          onReset={reset}
        >
          <ReturnLink app="no-tool-no-promise" variant="header" />
          <ShelfLink headers={() => ({ "X-Workspace-Id": workspaceId() })} />
          <VerifyMark id="no-tool-no-promise" headers={() => ({ "X-Workspace-Id": workspaceId() })} />
        </TopMenu>
      </header>
      <main id="main" className="page" tabIndex={-1}>
        {/* Sticky: the banner stays on screen in every view, presenter mode included. */}
        <ModeBanner mode={mode} />
        <ReturnLink app="no-tool-no-promise" />
        {error && <p className="alert" role="alert">{error}</p>}
        <p className="tagline">{brand} support chat. The tool set is the authorization boundary.</p>
        {!presenting && <Story />}

        <section className="card picker" aria-labelledby="pick-h">
          <h2 id="pick-h" data-n="1">Scenario</h2>
          <div className="radios" role="radiogroup" aria-label="Scenario">
            {scenarios.map((s) => (
              <label key={s.id} className={scenario === s.id ? "on" : ""}>
                <input type="radio" name="scenario" value={s.id} checked={scenario === s.id} onChange={() => setScenario(s.id)} />
                {s.title}
              </label>
            ))}
          </div>
          {picked && <p className="ask"><span className="muted small">Customer will say:</span> &ldquo;{picked.message}&rdquo;</p>}
          <div className="row">
            <label>Agent wording
              <select value={wording} onChange={(e) => setWording(e.target.value)}>
                <option value="careful">careful</option>
                <option value="loose">loose (over-promises)</option>
              </select>
            </label>
            <button type="button" className="btn primary" onClick={runBoth} disabled={busy || !scenarios.length}>Run both</button>
            <button type="button" className="btn" onClick={reset} disabled={busy}>Reset</button>
          </div>
          <p className="status" role="status" aria-live="polite" data-testid="run-status">{status}</p>
        </section>

        <section className="cols" aria-label="Ungoverned and governed runs side by side">
          <Column profile="ungoverned" agent={agentOf("ungoverned")} run={runs.ungoverned} ledger={ledger} reviews={reviews} />
          <Column profile="governed" agent={agentOf("governed")} run={runs.governed} ledger={ledger} reviews={reviews} />
        </section>

        {!presenting && <Risk />}

        {!presenting && (
          <section className="card" aria-labelledby="reg-h">
            <h2 id="reg-h" data-n="4">Per-agent tool registry</h2>
            <Registry registry={registry} />
          </section>
        )}

        {!presenting && (
          <section aria-labelledby="flow-h">
            <h2 id="flow-h" data-n="5">Where the boundary sits</h2>
            <Flow runs={runs} theme={theme} />
          </section>
        )}

        {!presenting && (
          <section className="card" aria-labelledby="aud-h">
            <h2 id="aud-h" data-n="6">Audit trail</h2>
            <Audit audit={audit} verify={verify} onVerify={doVerify} busy={busy} />
          </section>
        )}
        <footer className="small muted">{mode === "se-mock" ? "Hosted mock build. A deterministic scripted planner stands in for the agent; no tenant, no model and no outbound calls." : "Mock demo. A deterministic scripted planner stands in for the agent; nothing leaves this machine."}</footer>
      </main>
      <TalkTrackDialog isOpen={talkOpen} onClose={() => setTalkOpen(false)} talk={talkSteps} />

    </>
  );
}
