/* Election-night returns panel. Independent stream: /api/returns (Texas SOS counts) and /api/calls
   (outlet projections register). Counts and calls are never mixed: a call is shown with its outlet,
   time and link; a count is shown with its SOS data version and reporting state. */
(function () {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n = v => (v == null || !Number.isFinite(Number(v))) ? '—' : Number(v).toLocaleString('en-US');
  const pct = v => (v == null || !Number.isFinite(Number(v))) ? '—' : Number(v).toFixed(1) + '%';
  const party = p => ({ REP: 'R', DEM: 'D', LIB: 'L', GRE: 'G', IND: 'I', W: 'W' }[p] || p || '');
  const pclass = p => ({ REP: 'rt-r', DEM: 'rt-d' }[p] || 'rt-o');
  const central = iso => { const d = new Date(iso); return isNaN(d) ? esc(iso) : d.toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }); };
  // SOS publishes 'Nov 04, 2026 01:28:46' in UTC with no zone marker; show it in Central, keep the raw string on hover.
  const sosTime = s => { const m = /^([A-Za-z]{3}) (\d{1,2}), (\d{4}) (\d{1,2}):(\d{2}):(\d{2})$/.exec(String(s || '').trim()); if (!m) return esc(s); const mo = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(m[1]); if (mo < 0) return esc(s); const d = new Date(Date.UTC(+m[3], mo, +m[2], +m[4], +m[5], +m[6])); return `<span title="SOS clock: ${esc(s)} UTC">${central(d.toISOString())}</span>`; };
  const countyName = s => String(s || '').replace(/\bMclennan\b/, 'McLennan').replace(/\bDewitt\b/, 'DeWitt').replace(/\bMcmullen\b/, 'McMullen').replace(/\bMcculloch\b/, 'McCulloch');
  let mount = null, timer = null;

  async function getJSON(url) {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) throw Error('HTTP ' + r.status);
    return r.json();
  }

  function raceTable(r) {
    const rows = r.candidates.slice(0, 4).map(c => `<tr><td><span class="rt-chip ${pclass(c.party)}">${esc(party(c.party))}</span> ${esc(c.name)}</td><td class="num">${n(c.votes)}</td><td class="num">${pct(c.pct)}</td><td class="num muted">${n(c.early_votes)}</td></tr>`).join('');
    return `<div class="rt-race"><h4>${esc(r.office)} <span class="muted">(${window.CT_CANVASSED ? 'canvassed' : 'SOS partial'})</span></h4><table><thead><tr><th>Candidate</th><th class="num">Votes</th><th class="num">Share</th><th class="num">Early</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="rt-foot">${window.CT_CANVASSED ? 'Canvassed' : 'SOS partial'}: ${n(r.total_votes)} votes counted · ${window.CT_CANVASSED ? '' : 'current '}margin ${n(r.margin_votes)} votes</p></div>`;
  }

  // SOS statewide figures are a partial sum of the counties that have uploaded to the SOS platform. Large
  // counties post to their own sites (and to the AP) before they appear here, so the SOS partial can lean the
  // opposite way from every outlet. Say so, and put the aggregator's statewide figures beside the SOS ones.
  function aggregatorTables(v) {
    const comps = ((v && v.comparisons) || []).filter(c => c.state === 'TX' && c.aggregator && (c.rows || []).length);
    if (!comps.length) return '';
    const at = v.aggregator && v.aggregator.fetched_at;
    const tables = comps.map(c => {
      const rows = (c.rows || []).filter(r => r.in_aggregator && r.aggregator_votes > 0).sort((a, b) => b.aggregator_votes - a.aggregator_votes).slice(0, 4);
      const tr = rows.map(r => `<tr><td>${chip(r.party)} ${esc(r.candidate)}</td><td class="num">${n(r.aggregator_votes)}</td><td class="num">${pct(r.aggregator_pct)}</td></tr>`).join('');
      const lead = rows[0], second = rows[1];
      return `<div class="rt-race"><h4>${esc(c.contest)} — statewide</h4><table><thead><tr><th>Candidate</th><th class="num">Votes</th><th class="num">Share</th></tr></thead><tbody>${tr}</tbody></table>
        <p class="rt-foot">${pct(c.aggregator.percent_reporting)} reporting · ${n(c.aggregator.total_votes)} votes · margin ${lead && second ? n(lead.aggregator_votes - second.aggregator_votes) : '—'} · ${c.aggregator.called ? 'called by civicAPI' : 'not called'}</p></div>`;
    }).join('');
    return `<h4>Statewide count — county-direct aggregator (civicAPI)</h4><p class="rt-foot">Counts as reported by county election authorities and aggregated by civicAPI; this is the same county-direct basis wire services use, and it runs ahead of the Secretary of State's platform while large counties upload. Fetched ${at ? central(at) : '—'}. Unofficial; not a Civic Telemetry call.</p><div class="rt-grid">${tables}</div>`;
  }

  function crossCheck(d, v) {
    const rep = d.reporting || {}, cr = rep.counties || {};
    const missing = (d.counties || []).filter(c => !(c.races || []).some(r => r.total_votes > 0)).map(c => countyName(c.county));
    const comps = ((v && v.comparisons) || []).filter(c => c.state === 'TX' && c.official && c.aggregator);
    const partial = cr.reported != null && cr.total && cr.reported < cr.total;
    if (!partial && !comps.some(c => (c.flags || []).length)) return '';
    const rows = comps.map(c => {
      const off = (c.official.candidates || []).filter(x => !x.write_in).slice(0, 2);
      const agg = c.aggregator || {};
      const aggRows = (c.rows || []).filter(r => off.some(o => o.name === r.candidate));
      const cells = off.map(o => { const a = aggRows.find(r => r.candidate === o.name) || {}; return `<tr><td><span class="rt-chip ${pclass(o.party)}">${esc(party(o.party))}</span> ${esc(o.name)}</td><td class="num">${pct(o.pct)}</td><td class="num">${pct(a.aggregator_pct)}</td><td class="num ${Math.abs(a.gap_points || 0) >= 0.5 ? 'rt-gap' : 'muted'}">${a.gap_points == null ? '—' : (a.gap_points > 0 ? '+' : '') + Number(a.gap_points).toFixed(1)}</td></tr>`; }).join('');
      return `<div class="rt-race"><h4>${esc(c.contest)}</h4><table><thead><tr><th>Candidate</th><th class="num">${window.CT_CANVASSED ? 'SOS canvassed' : 'SOS partial'}</th><th class="num">Aggregator</th><th class="num">Gap (pts)</th></tr></thead><tbody>${cells}</tbody></table>
        <p class="rt-foot">SOS ${n(c.official.total_votes)} votes from ${n(cr.reported)} of ${n(cr.total)} counties · aggregator ${n(agg.total_votes)} votes, ${pct(agg.percent_reporting)} reporting${v && v.aggregator && v.aggregator.fetched_at ? ' (fetched ' + central(v.aggregator.fetched_at) + ')' : ''}${(c.flags || []).length ? ' · <b>flagged: ' + esc((c.flags || []).join(', ')) + '</b>' : ''}</p></div>`;
    }).join('');
    return `<h4>Official Secretary of State feed — partial</h4><div class="callout rt-crosscheck"><strong>Read the SOS numbers as a partial.</strong> ${n(cr.reported)} of ${n(cr.total)} counties have uploaded results to the Secretary of State's platform.${missing.length ? ' Not yet in the SOS feed: <b>' + esc(missing.join(', ')) + '</b>.' : ''} Large counties publish to their own sites and to wire services before they reach SOS, so the SOS statewide share can differ sharply from what outlets show. The verification stream compares the SOS partial with the county-direct aggregator below; a gap over 0.5 points is flagged, not hidden.</div>
      ${rows ? (window.CT_CANVASSED ? '<h4>SOS canvassed vs aggregator (statewide)</h4><div class="rt-grid">' : (window.CT_CANVASSED ? '<h4>SOS canvassed vs aggregator (statewide)</h4><div class="rt-grid">' : '<h4>SOS partial vs aggregator (statewide)</h4><div class="rt-grid">')) + rows + '</div>' : ''}`;
  }

  function countyTable(d) {
    const key = d.key_races.filter(r => /SENATOR|GOVERNOR/.test(r.office) && !/LIEUTENANT/.test(r.office)).map(r => r.race_id);
    const head = d.key_races.filter(r => key.includes(r.race_id)).map(r => `<th>${esc(r.office.replace('U. S. ', 'U.S. ').replace(/\s+$/, ''))}</th>`).join('');
    const senateVotes = c => { const r = (c.races || []).find(x => x.race_id === key[0]); return r ? r.total_votes : null; };
    const rows = d.counties.slice().sort((a, b) => (senateVotes(b) || 0) - (senateVotes(a) || 0)).map(c => {
      const sv = senateVotes(c);
      const cells = key.map(id => { const r = c.races.find(x => x.race_id === id); if (!r || !r.leader) return '<td class="muted">—</td>'; return `<td><span class="rt-chip ${pclass(r.leader.party)}">${esc(party(r.leader.party))}</span> ${esc(r.leader.name.split('/')[0])} <span class="muted">+${n(r.margin_votes)}</span></td>`; }).join('');
      return `<tr><td>${esc(countyName(c.county))}</td><td class="num">${sv ? n(sv) : '<span class="muted">not in SOS feed yet</span>'}</td>${cells}</tr>`;
    }).join('');
    return `<table class="rt-counties"><thead><tr><th>County</th><th class="num">Votes in U.S. Senate race</th>${head}</tr></thead><tbody>${rows}</tbody></table><p class="rt-foot">A county shows "not in SOS feed yet" until its results reach the Secretary of State's platform; counties publish to their own sites first.</p>`;
  }

  function compactRaces(d, pred, title, label, ac) {
    const rs = (d.races || []).filter(pred);
    if (!rs.length) return '';
    const rows = rs.map(r => {
      const l = r.leader, cs = r.candidates || [];
      const top = cs.slice(0, 2).map(c => `${esc(party(c.party))} ${esc(c.name)} ${n(c.votes)}`).join(' · ');
      const code = r.office.replace('U. S. REPRESENTATIVE DISTRICT', 'TX-').replace(/\s+/g, '').replace(/^TX-0?/, 'TX-');
      const call = ac && ac.house && ac.house[code];
      const callCell = ac ? `<td>${call ? chip(call.party) + ' ' + esc(call.name) + ' <span class="muted">civicAPI</span>' : '<span class="muted">not called</span>'}</td>` : '';
      return `<tr><td>${esc(r.office.replace('U. S. REPRESENTATIVE DISTRICT', 'TX-').replace(/\s+/g, ' '))}</td><td>${l ? chip(l.party) + ' ' + esc(l.name) : '<span class="muted">—</span>'}</td><td class="num">${n(r.margin_votes)}</td><td class="num">${n(r.total_votes)}</td>${callCell}<td class="muted">${top}</td></tr>`;
    }).join('');
    return `<details class="rt-more"><summary>${esc(title)} (${rs.length})</summary><div class="nt-scroll"><table><thead><tr><th>${esc(label)}</th><th>Leader</th><th class="num">Margin</th><th class="num">Votes</th>${ac ? '<th>Called (civicAPI)</th>' : ''}<th>Top two</th></tr></thead><tbody>${rows}</tbody></table></div></details>`;
  }
  const chip = p => `<span class="rt-chip ${pclass(p)}">${esc(party(p))}</span>`;

  // civicAPI decision-desk calls for Texas races (from /api/national). Labelled as civicAPI's calls; they are not
  // outlet projections (the register below) and not counts.
  function aggregatorCalls(nat) {
    const out = { senate: null, governor: null, house: {}, asOf: {} };
    if (!nat || !nat.chambers) return out;
    const sen = nat.chambers.senate, gov = nat.chambers.governors, house = nat.chambers.house;
    const tx = ch => ((ch && ch.regions) || []).find(r => r.code === 'TX');
    out.senate = tx(sen) && tx(sen).called; out.asOf.senate = sen && sen.last_updated;
    out.governor = tx(gov) && tx(gov).called; out.asOf.governor = gov && gov.last_updated;
    ((house && house.regions) || []).filter(r => /^TX-/.test(r.code)).forEach(r => { if (r.called) out.house[r.code.replace(/^TX-0?/, 'TX-')] = r.called; });
    out.asOf.house = house && house.last_updated; out.carried = { senate: !!(sen && sen.carried), governor: !!(gov && gov.carried), house: !!(house && house.carried) };
    return out;
  }
  function aggregatorCallsHTML(ac) {
    if (!ac || !ac.asOf) return '';
    const houseList = Object.entries(ac.house).sort((a, b) => Number(a[0].slice(3)) - Number(b[0].slice(3)));
    const row = (race, call, asOf, carried) => `<tr><td>${esc(race)}</td><td>${call ? chip(call.party) + ' ' + esc(call.name) : '<span class="muted">not called</span>'}</td><td class="muted">${asOf ? central(asOf) : '—'}${carried ? ' · last-known' : ''}</td></tr>`;
    return `<h4>civicAPI decision-desk calls — Texas</h4><p class="rt-foot">Calls made by the aggregator's own desk, shown with the aggregator's source clock. Not an outlet projection, not an official result, not a Civic Telemetry call.</p>
      <table><thead><tr><th>Race</th><th>civicAPI call</th><th>Source updated</th></tr></thead><tbody>${row('U.S. Senate', ac.senate, ac.asOf.senate, ac.carried.senate)}${row('Governor', ac.governor, ac.asOf.governor, ac.carried.governor)}${houseList.map(([k, v]) => row('U.S. House ' + k, v, ac.asOf.house, ac.carried.house)).join('')}</tbody></table>
      <p class="rt-foot">${houseList.length} of 38 Texas U.S. House districts called by civicAPI${houseList.length ? '' : ' so far'}.</p>`;
  }

  function callsTable(c) {
    if (!c || !Array.isArray(c.calls) || !c.calls.length) return '<p class="rt-foot">No race calls recorded. A call is an outlet\'s projection, never a count; this register lists outlet, time and link when one is recorded.</p>';
    const rows = c.calls.map(x => `<tr><td>${esc(x.race)}</td><td>${esc(x.called_for)}</td><td>${esc(x.outlet)}</td><td>${x.called_at ? central(x.called_at) : '—'}</td><td>${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">source ↗</a>` : '—'}</td></tr>`).join('');
    return `<table><thead><tr><th>Race</th><th>Called for</th><th>Outlet</th><th>Time</th><th>Link</th></tr></thead><tbody>${rows}</tbody></table>`;
  }

  const electionDayLabel = ed => { const m = /^(\d{2})(\d{2})(\d{4})$/.exec(String(ed || '')); if (!m) return ''; const dt = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2])); return Number.isNaN(dt.getTime()) ? '' : ' · ' + new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' }).format(dt).toUpperCase(); };

  const FINAL_CHANGES = {"unofficial_version":"117","canvassed_version":"118","rows":[{"office":"U. S. REPRESENTATIVE DISTRICT 23","leader":"KATY PADILLA STOUT","party":"DEM","leader_changed":false,"unofficial":272437,"canvassed":274743},{"office":"U. S. REPRESENTATIVE DISTRICT 1","leader":"NATHANIEL MORAN (I)","party":"REP","leader_changed":false,"unofficial":263585,"canvassed":264124},{"office":"U. S. REPRESENTATIVE DISTRICT 10","leader":"CHRIS GOBER","party":"REP","leader_changed":false,"unofficial":300257,"canvassed":301233},{"office":"U. S. REPRESENTATIVE DISTRICT 11","leader":"AUGUST PFLUGER (I)","party":"REP","leader_changed":false,"unofficial":232980,"canvassed":233951},{"office":"U. S. REPRESENTATIVE DISTRICT 12","leader":"CRAIG GOLDMAN (I)","party":"REP","leader_changed":false,"unofficial":271894,"canvassed":272542},{"office":"U. S. REPRESENTATIVE DISTRICT 13","leader":"RONNY JACKSON (I)","party":"REP","leader_changed":false,"unofficial":242331,"canvassed":242853},{"office":"U. S. REPRESENTATIVE DISTRICT 14","leader":"RANDY WEBER (I)","party":"REP","leader_changed":false,"unofficial":282549,"canvassed":283122},{"office":"U. S. REPRESENTATIVE DISTRICT 15","leader":"BOBBY PULIDO","party":"DEM","leader_changed":false,"unofficial":202509,"canvassed":202974},{"office":"U. S. REPRESENTATIVE DISTRICT 16","leader":"VERONICA ESCOBAR (I)","party":"DEM","leader_changed":false,"unofficial":195790,"canvassed":197664},{"office":"U. S. REPRESENTATIVE DISTRICT 17","leader":"PETE SESSIONS (I)","party":"REP","leader_changed":false,"unofficial":267957,"canvassed":269070},{"office":"U. S. REPRESENTATIVE DISTRICT 18","leader":"CHRISTIAN DASHAUN MENEFEE","party":"DEM","leader_changed":false,"unofficial":224477,"canvassed":225206},{"office":"U. S. REPRESENTATIVE DISTRICT 19","leader":"TOM SELL","party":"REP","leader_changed":false,"unofficial":221753,"canvassed":222441},{"office":"U. S. REPRESENTATIVE DISTRICT 2","leader":"STEVE TOTH","party":"REP","leader_changed":false,"unofficial":283915,"canvassed":284602},{"office":"U. S. REPRESENTATIVE DISTRICT 20","leader":"JOAQUIN CASTRO (I)","party":"DEM","leader_changed":false,"unofficial":192494,"canvassed":194791},{"office":"U. S. REPRESENTATIVE DISTRICT 21","leader":"MARK TEIXEIRA","party":"REP","leader_changed":false,"unofficial":356390,"canvassed":360144},{"office":"U. S. REPRESENTATIVE DISTRICT 22","leader":"TREVER NEHLS","party":"REP","leader_changed":false,"unofficial":289765,"canvassed":290733},{"office":"U. S. REPRESENTATIVE DISTRICT 24","leader":"BETH VAN DUYNE (I)","party":"REP","leader_changed":false,"unofficial":321448,"canvassed":322136},{"office":"U. S. REPRESENTATIVE DISTRICT 25","leader":"ROGER WILLIAMS (I)","party":"REP","leader_changed":false,"unofficial":265575,"canvassed":266110},{"office":"U. S. REPRESENTATIVE DISTRICT 26","leader":"BRANDON GILL (I)","party":"REP","leader_changed":false,"unofficial":334900,"canvassed":336207},{"office":"U. S. REPRESENTATIVE DISTRICT 27","leader":"MICHAEL CLOUD (I)","party":"REP","leader_changed":false,"unofficial":282416,"canvassed":284069},{"office":"U. S. REPRESENTATIVE DISTRICT 28","leader":"HENRY CUELLAR (I)","party":"DEM","leader_changed":false,"unofficial":172312,"canvassed":172789},{"office":"U. S. REPRESENTATIVE DISTRICT 29","leader":"SYLVIA GARCIA (I)","party":"DEM","leader_changed":false,"unofficial":167608,"canvassed":167975},{"office":"U. S. REPRESENTATIVE DISTRICT 3","leader":"KEITH SELF (I)","party":"REP","leader_changed":false,"unofficial":320910,"canvassed":322635},{"office":"U. S. REPRESENTATIVE DISTRICT 30","leader":"FREDERICK D. HAYNES III","party":"DEM","leader_changed":false,"unofficial":226118,"canvassed":226425},{"office":"U. S. REPRESENTATIVE DISTRICT 31","leader":"JOHN CARTER (I)","party":"REP","leader_changed":false,"unofficial":304973,"canvassed":306073},{"office":"U. S. REPRESENTATIVE DISTRICT 32","leader":"JACE YARBROUGH","party":"REP","leader_changed":false,"unofficial":277615,"canvassed":278197},{"office":"U. S. REPRESENTATIVE DISTRICT 33","leader":"COLIN ALLRED","party":"DEM","leader_changed":false,"unofficial":192100,"canvassed":192354},{"office":"U. S. REPRESENTATIVE DISTRICT 35","leader":"JOHNNY C. GARCIA","party":"DEM","leader_changed":false,"unofficial":252558,"canvassed":254737},{"office":"U. S. REPRESENTATIVE DISTRICT 36","leader":"BRIAN BABIN (I)","party":"REP","leader_changed":false,"unofficial":257689,"canvassed":258256},{"office":"U. S. REPRESENTATIVE DISTRICT 37","leader":"GREG CASAR","party":"DEM","leader_changed":false,"unofficial":304426,"canvassed":305444},{"office":"U. S. REPRESENTATIVE DISTRICT 38","leader":"JON BONCK","party":"REP","leader_changed":false,"unofficial":305101,"canvassed":305878},{"office":"U. S. REPRESENTATIVE DISTRICT 4","leader":"PAT FALLON (I)","party":"REP","leader_changed":false,"unofficial":306215,"canvassed":308266},{"office":"U. S. REPRESENTATIVE DISTRICT 5","leader":"LANCE GOODEN (I)","party":"REP","leader_changed":false,"unofficial":253133,"canvassed":253754},{"office":"U. S. REPRESENTATIVE DISTRICT 6","leader":"JAKE ELLZEY (I)","party":"REP","leader_changed":false,"unofficial":268408,"canvassed":269261},{"office":"U. S. REPRESENTATIVE DISTRICT 7","leader":"LIZZIE PANNILL FLETCHER (I)","party":"DEM","leader_changed":false,"unofficial":226490,"canvassed":227388},{"office":"U. S. REPRESENTATIVE DISTRICT 8","leader":"JESSICA HART STEINMANN","party":"REP","leader_changed":false,"unofficial":266466,"canvassed":267258},{"office":"U. S. REPRESENTATIVE DISTRICT 9","leader":"LETICIA GUTIERREZ","party":"DEM","leader_changed":false,"unofficial":170419,"canvassed":170772},{"office":"U. S. SENATOR","leader":"JAMES TALARICO","party":"DEM","leader_changed":false,"unofficial":9889704,"canvassed":9930553},{"office":"U. S. REPRESENTATIVE DISTRICT 34","leader":"VICENTE GONZALEZ (I)","party":"DEM","leader_changed":false,"unofficial":202091,"canvassed":203281},{"office":"GOVERNOR","leader":"GINA HINOJOSA","party":"DEM","leader_changed":false,"unofficial":9907381,"canvassed":9946696},{"office":"LIEUTENANT GOVERNOR","leader":"VIKKI GOODWIN","party":"DEM","leader_changed":false,"unofficial":9828050,"canvassed":9866533},{"office":"ATTORNEY GENERAL","leader":"NATHAN JOHNSON","party":"DEM","leader_changed":false,"unofficial":9801621,"canvassed":9836729},{"office":"COMPTROLLER OF PUBLIC ACCOUNTS","leader":"SARAH ECKHARDT","party":"DEM","leader_changed":false,"unofficial":9774685,"canvassed":9810219},{"office":"COMMISSIONER OF THE GENERAL LAND OFFICE","leader":"BENJAMIN FLORES","party":"DEM","leader_changed":false,"unofficial":9747005,"canvassed":9782670},{"office":"COMMISSIONER OF AGRICULTURE","leader":"CLAYTON TUCKER","party":"DEM","leader_changed":false,"unofficial":9729656,"canvassed":9764882},{"office":"RAILROAD COMMISSIONER","leader":"JON ROSENTHAL","party":"DEM","leader_changed":false,"unofficial":9717302,"canvassed":9751749},{"office":"CHIEF JUSTICE, SUPREME COURT","leader":"MAGGIE ELLIS","party":"DEM","leader_changed":false,"unofficial":9728174,"canvassed":9764858},{"office":"JUSTICE, SUPREME COURT, PLACE 2 - UNEXPIRED TERM","leader":"CHARI KELLY","party":"DEM","leader_changed":false,"unofficial":9699229,"canvassed":9736698},{"office":"JUSTICE, SUPREME COURT, PLACE 7","leader":"KRISTEN HAWKINS","party":"DEM","leader_changed":false,"unofficial":9684831,"canvassed":9722142},{"office":"JUSTICE, SUPREME COURT, PLACE 8","leader":"GISELA D. TRIANA","party":"DEM","leader_changed":false,"unofficial":9676961,"canvassed":9714321},{"office":"JUDGE, COURT OF CRIMINAL APPEALS, PLACE 3","leader":"OKEY ANYIAM","party":"DEM","leader_changed":false,"unofficial":9672156,"canvassed":9709417},{"office":"JUDGE, COURT OF CRIMINAL APPEALS, PLACE 4","leader":"AUDRA RILEY","party":"DEM","leader_changed":false,"unofficial":9656197,"canvassed":9692968},{"office":"JUDGE, COURT OF CRIMINAL APPEALS, PLACE 9","leader":"HOLLY TAYLOR","party":"DEM","leader_changed":false,"unofficial":9645775,"canvassed":9682816}]};
  function finalBlock() {
    const fc = FINAL_CHANGES, sgn = x => (x > 0 ? '+' : x < 0 ? '\u2212' : '\u00b1') + n(Math.abs(x));
    const rows = fc.rows.map(r => `<tr><td>${esc(r.office)}</td><td>${chip(r.party)} ${esc(r.leader)}${r.leader_changed ? ' <span class="muted">(leader changed in the canvass)</span>' : ''}</td><td class="num">${n(r.unofficial)}</td><td class="num">${n(r.canvassed)}</td><td class="num">${sgn(r.canvassed - r.unofficial)}</td></tr>`).join('');
    return `<p class="callout"><strong>Final edition.</strong> Texas results certified by the state canvass on December 4, 2026. This record is complete and will not be updated.</p>
      <p class="rt-foot">Totals are the county-canvassed returns as reported by the Texas Secretary of State on December 8, 2026, 2:22 p.m. CT. Unofficial election-night figures are preserved in the edition history.</p>
      <p class="rt-foot">The Texas Legislature formally canvasses the governor and lieutenant governor races on January 12, 2027 (Tex. Elec. Code \u00a7 67.011). The totals shown are the counties' canvassed returns.</p>
      <p class="rt-foot">No recount was requested in any race shown here. A recount in Texas House District 61, which this site does not cover, was pending at certification.</p>
      <div class="rt-race rt-final"><h4>What changed in the canvass</h4><p class="rt-foot">Total votes per race: the unofficial returns as last updated by the Secretary of State before the canvass (November 4, 2026, 4:48 p.m. CT, data v${esc(fc.unofficial_version)}) against the canvassed returns (data v${esc(fc.canvassed_version)}). Leader from the canvassed returns.</p>
      <details><summary>All ${fc.rows.length} races</summary><div class="table-wrap"><table><thead><tr><th>Race</th><th>Leader (canvassed)</th><th class="num">Unofficial</th><th class="num">Canvassed</th><th class="num">Difference</th></tr></thead><tbody>${rows}</tbody></table></div></details></div>`;
  }

  function render(d, c, v, nat) {
    if (!mount) return;
    if (!d || d.status !== 'active') {
      const why = d && d.status === 'awaiting_activation' ? 'The Secretary of State activates election-night returns after polls close (7 p.m. Central). This panel switches on automatically; counts will appear here with the SOS data version and reporting progress.'
        : d && d.status === 'unreachable' ? 'The Secretary of State returns feed could not be reached at the last check.' : 'Returns stream unavailable.';
      mount.innerHTML = `<div class="rt-lede"><div class="eyebrow">01 / ELECTION RESULTS</div></div><div class="rt-head"><h3>Election results</h3><span class="badge">${esc((d && d.status) || 'unavailable')}</span></div><p>${why}</p><p class="rt-foot">Source: <a href="https://results.texas-election.com/" target="_blank" rel="noopener">Texas Secretary of State — Election Night Returns ↗</a>${d && d.checked_at ? ' · checked ' + central(d.checked_at) : ''}</p>`;
      return;
    }
    const rep = d.reporting || {};
    // Flips to certified only when the Secretary of State feed itself publishes the official canvass report.
    const certified = !!(d.certification && d.certification.status === 'certified');
    window.CT_CANVASSED = certified;
    window.CT_CANVASSED = certified;
    const sosDate = (() => { const m = /^([A-Za-z]{3}) (\d{1,2}), (\d{4}) (\d{1,2}):(\d{2}):(\d{2})$/.exec(String(d.sos_last_updated || '').trim()); if (!m) return null; const mo = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(m[1]); return mo < 0 ? null : Date.UTC(+m[3], mo, +m[2], +m[4], +m[5], +m[6]); })();
    const quiet = sosDate && Date.parse(d.fetched_at) - sosDate > 864e5;
    const turnoutCounties = (typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.counties)) ? DATA.counties.length : null;
    const bar = (x, label) => { const a = x && x.reported, b = x && x.total; const w = (a && b) ? Math.round(100 * a / b) : 0; return `<div class="rt-bar"><span>${label}</span><div><i style="width:${w}%"></i></div><b>${n(a)} / ${n(b)}</b></div>`; };
    mount.innerHTML = `<div class="rt-lede"><div class="eyebrow">01 / ${certified ? 'CERTIFIED RESULTS' : 'UNOFFICIAL ELECTION RESULTS'}${electionDayLabel(d.source && d.source.election_date)}</div><h2>${n(rep.counties && rep.counties.reported)} of ${n(rep.counties && rep.counties.total)} counties have uploaded results to the Secretary of State.</h2><p>${certified ? 'Certified in the state canvass, as published by the Secretary of State.' : 'Preliminary and unofficial until the state canvass. Counts may be revised in the canvass.'} Civic Telemetry reports what each source said and when; it does not call races.${turnoutCounties ? ' This county count is counties uploading returns; the early voting turnout detail further down covers ' + turnoutCounties + ' counties. The two figures measure different things.' : ''}</p></div><div class="rt-head"><h3>${certified ? 'Texas returns — canvassed' : 'Unofficial election results'}</h3><span class="badge">${certified ? 'certified' : 'unofficial'} · SOS data v${esc(d.source.data_version)}</span></div>
      ${certified ? finalBlock() : ''}
      ${certified ? finalBlock() : ''}
      <p class="rt-foot">${esc(d.election && d.election.name)} · State source last updated ${sosTime(d.sos_last_updated)} · Retrieved by Civic Telemetry ${central(d.fetched_at)}${quiet ? ' · The state feed has not changed since its last update; the retrieval time is our latest check, not newer data.' : ''}${d.carried && !certified ? ' · <b>last-known</b> — SOS platform did not answer at ' + central(d.last_checked_at) + (d.source_error && d.source_error.detail && d.source_error.detail.status ? ' (HTTP ' + esc(d.source_error.detail.status) + ')' : '') + '; figures are the last successful fetch' : ''}</p>
      ${bar(rep.counties, 'Counties uploaded to SOS')}${(rep.precincts && rep.precincts.total >= 1000) ? bar(rep.precincts, 'Precincts reporting') : ''}${(rep.polling_locations && rep.polling_locations.total) ? bar(rep.polling_locations, 'Polling locations reporting') : ''}
      ${aggregatorTables(v)}
      ${crossCheck(d, v)}
      <div class="rt-grid">${d.key_races.map(raceTable).join('')}</div>
      ${compactRaces(d, r => r.category === 'federal' && /^U\. S\. REPRESENTATIVE/.test(r.office), (certified ? 'U.S. House — all Texas districts (canvassed; civicAPI call column)' : (certified ? 'U.S. House — all Texas districts (canvassed; civicAPI call column)' : 'U.S. House — all Texas districts (SOS partial; civicAPI call column)')), 'District', aggregatorCalls(nat))}
      ${compactRaces(d, r => r.category === 'statewide' && !d.key_races.some(k => k.race_id === r.race_id), 'Other statewide races', 'Office')}
      <h4>Monitored counties</h4>${countyTable(d)}
      ${aggregatorCallsHTML(aggregatorCalls(nat))}
      <h4>Race calls (outlet projections)</h4>${callsTable(c)}
      <p class="rt-foot">${d.rules.map(esc).join(' ')} Source: <a href="${esc(d.source.url)}" target="_blank" rel="noopener">${esc(d.source.name)} ↗</a>. Every fetched payload is archived by hash; see <a href="/returns/${esc(d.version)}.json">this version</a>.</p>`;
  }

  let noticesCache = null;
  function noticesHTML(nt) {
    const list = ((nt && nt.sources) || []).filter(s => (s.panels || []).includes('returns'));
    if (!list.length) return '';
    return `<details class="rt-notices"><summary>Sources and required notices (${list.length})</summary><ul>${list.map(s => `<li><b><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)} ↗</a></b> <span class="badge">${esc(s.review_status)}</span><br>${esc(s.notice)}<br><span class="muted">${esc(s.attribution)}</span></li>`).join('')}</ul></details>`;
  }
  async function refresh() {
    let d = null, c = null;
    try { d = await getJSON('/api/returns'); } catch (e) { d = { status: 'unavailable' }; }
    try { c = await getJSON('/api/calls'); } catch (e) { c = null; }
    let v = null; try { v = await getJSON('/api/verification'); } catch (e) { v = null; }
    let nat = null; try { nat = await getJSON('/api/national'); } catch (e) { nat = null; }
    if (!noticesCache) { try { noticesCache = await getJSON('/api/notices'); } catch (e) { noticesCache = null; } }
    render(d, c, v, nat);
    window.CT_RETURNS_FETCHED = (d && d.status === 'active') ? d.fetched_at : null;
    if (window.CivicMasthead) { window.CivicMasthead.update(); } else { const mt = document.getElementById('edition-date'); if (mt && window.CT_RETURNS_FETCHED) mt.textContent = 'Results retrieved ' + (typeof centralTime === 'function' ? centralTime(window.CT_RETURNS_FETCHED) : central(window.CT_RETURNS_FETCHED)) + ' · turnout reviewed ' + (typeof DATA !== 'undefined' && DATA ? DATA.reviewed_at : ''); }
    if (mount && noticesCache) mount.insertAdjacentHTML('beforeend', noticesHTML(noticesCache));
    const congress = document.getElementById('ct-congress');
    if (mount && congress && !congress.hidden) mount.hidden = true;
  }

  function mountPanel() {
    if (mount) return;
    const anchor = document.getElementById('snapshot-status') || document.querySelector('.nav');
    if (!anchor) return;
    mount = document.createElement('section');
    mount.id = 'returns-panel';
    mount.className = 'rt-panel';
    mount.setAttribute('aria-label', 'Texas election results');
    anchor.after(mount);
    refresh();
    timer = setInterval(() => { if (!document.hidden) refresh(); }, 300000);
  }

  window.ReturnsPanel = { mount: mountPanel, refresh };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(mountPanel, 800));
  else setTimeout(mountPanel, 800);
})();
