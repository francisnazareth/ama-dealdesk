"""Reference Model Governance Agent for the Atlas demo (deterministic). Fictitious data.
Usage: python reference_governor.py <seed_dir> <out_dir>
Replays 87_event_stream.jsonl through the governance checks, as the background agent would on the live bus."""
import json, sys, os

def load(d, f): return json.load(open(os.path.join(d, f)))

class Governor:
    def __init__(self, register, policies):
        self.r = register; self.p = {x['policyId']: x for x in policies['policies']}
        self.findings = []; self.outputs = {}; self.timeline = []; self.gate = []; self.status = 'GREEN'
        self.users = {u['userId']: u for u in register['users']}
        self.conf_threshold = self.p['GOV-009']['threshold']

    # ---- helpers
    def _f(self, ev, pol, sev, msg, key=None):
        fid = f"F-{pol}-{ev['eventId']}" + (f"-{key}" if key else '')
        f = dict(findingId=fid, policyId=pol, policyTitle=self.p[pol]['title'], severity=sev, eventId=ev['eventId'], eventType=ev['type'],
                 timestamp=ev['timestamp'], message=msg, state='OPEN' if sev in ('RED', 'AMBER') else 'RECORDED', key=key)
        return f
    def _date(self, ev): return ev['timestamp'][:10]

    def check(self, ev):
        out = []; d = self._date(ev); a = ev.get('actor', {})
        if a.get('type') == 'agent':
            reg = [x for x in self.r['agentVersions'] if x['agent'] == a['agent'] and x['version'] == a['version']]
            if not reg or reg[0]['autonomyLevel'] != a['autonomyLevel']:
                out.append(self._f(ev, 'GOV-003', 'RED', f"Agent {a['agent']} {a['version']} ({a['autonomyLevel']}) not in register"))
        llm = ev.get('llm')
        if llm:
            dep = [x for x in self.r['llmDeployments'] if x['deployment'] == llm['deployment']]
            ok = dep and dep[0]['region'] in self.r['allowedRegions'] and dep[0]['approvedFrom'] <= d and (ev.get('agent') in dep[0]['uses'])
            if not ok:
                out.append(self._f(ev, 'GOV-001', 'RED', f"LLM deployment {llm['deployment']} in region {llm.get('region')} is not approved for {ev.get('agent')} (allowed regions: {', '.join(self.r['allowedRegions'])})"))
            if not any(p['agent'] == ev.get('agent') and p['promptVersion'] == llm.get('promptVersion') for p in self.r['promptVersions']):
                out.append(self._f(ev, 'GOV-002', 'RED', f"Prompt version {llm.get('promptVersion')} not approved for {ev.get('agent')}"))
        for kind, ver in (ev.get('versions') or {}).items():
            m = [x for x in self.r['rulesetsAndAssumptions'] if x['kind'] == kind and x['version'] == ver]
            if not m or m[0]['effectiveFrom'] > d:
                out.append(self._f(ev, 'GOV-004', 'RED', f"{kind} {ver} not approved or not effective on {d}", key=kind))
        for cm in (ev.get('catModels') or ev['payload'].get('catModels') or []):
            m = [x for x in self.r['catModels'] if x['vendor'] == cm['vendor'] and x['version'] == cm['version']]
            if not m or m[0]['approvedFrom'] > d or (m[0].get('retiredFrom') and m[0]['retiredFrom'] <= d):
                out.append(self._f(ev, 'GOV-005', 'RED', f"Cat model {cm['vendor']} {cm['version']} not approved on {d}", key=cm['vendor'].replace(' ', '')))
        pl = ev['payload']
        if ev['type'] == 'PricingCompleted' and pl.get('llmNumericOutput'):
            out.append(self._f(ev, 'GOV-006', 'RED', 'Pricing numbers produced by an LLM'))
        if ev['type'] == 'TermsDraftCreated' and pl.get('llmClauseWordingChanged'):
            out.append(self._f(ev, 'GOV-006', 'RED', 'Clause wording changed by an LLM'))
        if ev['type'] in ('LayerDecisionRecorded', 'ExposureEscalationResolved', 'TermsEscalationResolved'):
            u = self.users.get(a.get('userId'))
            if a.get('type') != 'user' or not u:
                out.append(self._f(ev, 'GOV-006' if ev['type'] == 'LayerDecisionRecorded' else 'GOV-007', 'RED', 'Decision not made by a named human user'))
            else:
                need_reason = ev['type'] != 'LayerDecisionRecorded' or pl.get('underwriterAction') == 'EDIT'
                if need_reason and not pl.get('reason'):
                    out.append(self._f(ev, 'GOV-007', 'RED', 'Decision has no reason'))
                rr = pl.get('requiredRole')
                if rr and rr not in u['roles']:
                    out.append(self._f(ev, 'GOV-007', 'RED', f"{u['name']} ({', '.join(u['roles'])}) resolved an escalation that requires role {rr}"))
        for i in ev.get('inputs') or []:
            if self.outputs.get(i['ref']) != i['hash']:
                out.append(self._f(ev, 'GOV-008', 'RED', f"Input {i['ref']} hash does not match the producing output", key=i['ref']))
        conf = pl.get('confidence', {}).get('byComponent', {})
        for comp, v in conf.items():
            if v < self.conf_threshold:
                out.append(self._f(ev, 'GOV-009', 'AMBER', f"{comp} confidence {v} below {self.conf_threshold}; human review required", key=comp))
        if ev['type'] == 'IctIncident':
            esc = pl.get('retries', 0) > 3 or pl.get('durationSeconds', 0) > 900 or not pl.get('resolved', True)
            out.append(self._f(ev, 'GOV-010', 'AMBER' if esc else 'INFO', f"ICT incident: {pl['component']} {pl['kind']}, {pl.get('retries', 0)} retries, {pl.get('durationSeconds')} s; logged to DORA incident register"))
        return out

    def _recompute(self):
        reds = [f for f in self.findings if f['severity'] == 'RED' and f['state'] == 'OPEN']
        ambers = [f for f in self.findings if f['severity'] == 'AMBER' and f['state'] == 'OPEN']
        return 'RED' if reds else 'AMBER' if ambers else 'GREEN'

    def process(self, ev):
        new = self.check(ev)
        # remediation and acknowledgement
        rem = ev['payload'].get('remediates')
        if rem:
            f = next((x for x in self.findings if x['findingId'] == rem and x['state'] == 'OPEN'), None)
            if f and not [n for n in new if n['severity'] == 'RED']:
                f['state'] = 'CLEARED'; f['clearedByEventId'] = ev['eventId']; f['clearedAt'] = ev['timestamp']
        ack = ev['payload'].get('acknowledges')
        if ev['type'] == 'LowConfidenceAcknowledged' and ack:
            pol, comp = ack.split(':')
            for f in self.findings:
                if f['policyId'] == pol and f.get('key') == comp and f['state'] == 'OPEN':
                    f['state'] = 'ACKNOWLEDGED'; f['acknowledgedBy'] = ev['actor']['userId']; f['acknowledgedAt'] = ev['timestamp']; f['reason'] = ev['payload'].get('reason')
        # release gate (evaluated on status before this event's own findings)
        if ev['type'] == 'TermsReleaseRequested':
            st = self._recompute()
            decision = 'ALLOWED' if st == 'GREEN' and not new else 'BLOCKED'
            openf = [f['findingId'] for f in self.findings if f['state'] == 'OPEN']
            self.gate.append(dict(eventId=ev['eventId'], timestamp=ev['timestamp'], statusAtRequest=st, decision=decision, blockingFindings=openf))
            if decision == 'BLOCKED':
                g = self._f(ev, 'GOV-011', 'RED', f"Release blocked: governance status {st}; open findings {', '.join(openf)}")
                g['state'] = 'RECORDED'; new.append(g)
        if ev['type'] == 'TermsReleased':
            if not self.gate or self.gate[-1]['decision'] != 'ALLOWED':
                new.append(self._f(ev, 'GOV-011', 'RED', 'Terms released without an allowed release gate'))
        self.findings.extend(new)
        for o in ev.get('outputs') or []: self.outputs[o['ref']] = o['hash']
        st = self._recompute()
        action = None
        if st != self.status:
            action = {'RED': 'HOLD_PLACED', 'AMBER': 'ATTENTION', 'GREEN': 'HOLD_CLEARED' if self.status == 'RED' else 'GREEN'}[st]
            self.timeline.append(dict(eventId=ev['eventId'], timestamp=ev['timestamp'], fromStatus=self.status, toStatus=st, action=action,
                                      orchestrator='PAUSED' if st == 'RED' else 'RUNNING'))
            self.status = st
        return new

    def record(self, events):
        agents = sorted({(e['actor']['agent'], e['actor']['version'], e['actor']['autonomyLevel']) for e in events if e['actor'].get('type') == 'agent'})
        llms = sorted({(e['llm']['deployment'], e['llm']['region'], e['llm']['promptVersion']) for e in events if e.get('llm')})
        humans = [dict(eventId=e['eventId'], type=e['type'], userId=e['actor']['userId']) for e in events if e['actor'].get('type') == 'user']
        by = {}
        for f in self.findings: by.setdefault(f['severity'], 0); by[f['severity']] += 1
        return dict(finalStatus=self.status, eventsProcessed=len(events),
            agents=[dict(agent=a, version=v, autonomyLevel=l) for a, v, l in agents],
            llmCalls=[dict(deployment=d, region=r, promptVersion=p) for d, r, p in llms],
            handoffChain=[dict(ref=k, hash=v) for k, v in self.outputs.items()],
            humanDecisions=len(humans), humanDecisionsByUser={u: sum(1 for h in humans if h['userId'] == u) for u in sorted({h['userId'] for h in humans})},
            findingsBySeverity=by, ictIncidents=[f['findingId'] for f in self.findings if f['policyId'] == 'GOV-010'])

def run(seed):
    reg = load(seed, '86_approved_register.json'); pol = load(seed, '85_governance_policies.json')
    events = [json.loads(l) for l in open(os.path.join(seed, '87_event_stream.jsonl')) if l.strip()]
    g = Governor(reg, pol)
    for e in events: g.process(e)
    tid = events[0]['treatyId'] if events else None
    return dict(id=f'expected-governance-{tid}', docType='TestExpectations', partitionKey=events[0].get('partitionKey', 'WSV-PROPCAT-XOL') if events else None, treatyId=tid,
                policiesVersion=pol['version'], registerVersion=reg['version'], findings=g.findings, statusTimeline=g.timeline,
                releaseGate=g.gate, governanceRecord=g.record(events))

if __name__ == '__main__':
    seed, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
    res = run(seed); json.dump(res, open(os.path.join(out, 'governance_result.json'), 'w'), indent=2)
    print('Final status:', res['governanceRecord']['finalStatus'])
    for t in res['statusTimeline']: print(t['timestamp'], t['eventId'], t['fromStatus'], '->', t['toStatus'], t['action'])
    for f in res['findings']: print(f['findingId'], f['severity'], f['state'], '-', f['message'])
