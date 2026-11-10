"""Reference Terms Drafting implementation for the Atlas demo (deterministic). Fictitious data.
Usage: python reference_drafter.py <seed_dir> <out_dir>
Builds the TermsDraft JSON and the Word draft wording with tracked changes and comments."""
import json, sys, os, copy, datetime
from docx import Document
from docx.shared import Pt, RGBColor, Cm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

def load(d, f): return json.load(open(os.path.join(d, f)))
def pct(x, dp=2): return f"{x*100:.{dp}f}%"
def eur_m(x): return f"{x/1e6:,.2f}"

# ---------------- 1. Deterministic drafting ----------------
def build_terms_draft(seed):
    req = load(seed, '70_terms_drafting_request.json'); lib = load(seed, '71_clause_library.json')
    rules = load(seed, '72_drafting_rules.json'); terms = load(seed, '21_current_2027_treaty_terms_from_slip.json')
    L = {c['clauseId']: c for c in lib['clauses']}
    esc, notes, actions, changes = [], [], [], []
    # Layers and premium
    dec = {d['layer']: d for d in req['layerDecisions']}
    gnpi = terms['gnpiEstimate']; layers = []
    for l in terms['layers']:
        d = dec[l['name']]; agreed = d['agreedRateOnLine']
        dep = round(agreed * l['limit']); adj = round(dep / gnpi, rules['premium']['roundRatesTo'])
        ratio = round(agreed / d['technicalRateOnLine'], 4)
        layers.append(dict(layer=l['name'], limit=l['limit'], attachment=l['attachment'], reinstatements=l['reinstatements'],
            slipRateOnLine=l['proposedRateOnLine'], agreedRateOnLine=agreed, technicalRateOnLine=d['technicalRateOnLine'],
            agreedToTechnicalRatio=ratio, slipDepositPremium=l['depositPremium100Pct'], depositPremium=dep,
            adjustmentRateOfGnpi=adj, underwriterAction=d['underwriterAction'], reason=d['reason']))
        if agreed != l['proposedRateOnLine']:
            changes.append(dict(target=f"{l['name']} rate on line", fromValue=pct(l['proposedRateOnLine']), toValue=pct(agreed),
                basis=f"Underwriter {d['underwriterAction']} ({d['decidedBy']}); technical ROL {pct(d['technicalRateOnLine'])}"))
        if ratio < 0.95:
            esc.append(dict(rule='rate_below_technical_authority', layer=l['name'], agreed=agreed, technical=d['technicalRateOnLine'], ratio=ratio,
                requiredAction='Senior underwriter referral'))
        elif ratio < 1.0:
            notes.append(dict(rule='rate_below_technical_within_authority', layer=l['name'], ratio=ratio))
    totdep = sum(x['depositPremium'] for x in layers)
    premium = dict(depositPremiumTotal=totdep, slipDepositPremiumTotal=terms['depositPremiumTotal100Pct'],
        minimumAndDeposit=round(totdep * rules['premium']['minimumAndDepositPct']), gnpiEstimate=gnpi,
        changePct=round(totdep / terms['depositPremiumTotal100Pct'] - 1, 4))
    # Clauses
    selected = []
    for cid in req['slipClauseReferences']:
        c = L.get(cid)
        if not c:
            esc.append(dict(rule='unknown_clause', clauseId=cid, requiredAction='Legal review')); continue
        if c['status'] == 'withdrawn':
            r = L[c['replacedBy']]
            actions.append(dict(action='withdrawn_clause_replaced', fromClause=cid, toClause=r['clauseId'], toVersion=r['version']))
            notes.append(dict(rule='withdrawn_clause_replaced', fromClause=cid, toClause=r['clauseId']))
            selected.append(dict(clauseId=r['clauseId'], version=r['version'], source='replacement', replaces=cid)); continue
        if not c['standard']:
            esc.append(dict(rule='non_standard_clause', clauseId=cid, standardAlternative=c.get('variantOf'), note=c.get('notes'),
                requiredAction='Underwriter approval and Group Legal sign-off'))
        params = req['slipClauseParameters'].get(cid, {})
        for k, v in params.items():
            spec = c.get('parameters', {}).get(k, {})
            if ('standardMax' in spec and v > spec['standardMax']) or ('standard' in spec and v != spec['standard']):
                esc.append(dict(rule='parameter_outside_standard', clauseId=cid, parameter=k, value=v, standard=spec))
        selected.append(dict(clauseId=cid, version=c['version'], source='slip', parameters=params or None))
    present = {s['clauseId'] for s in selected}
    present |= {L[s['clauseId']].get('variantOf') for s in selected if L[s['clauseId']].get('variantOf')}  # a variant satisfies the mandatory clause; its use is escalated above
    for m in rules['mandatoryClauses']:
        if m not in present:
            selected.append(dict(clauseId=m, version=L[m]['version'], source='mandatory_added'))
            actions.append(dict(action='mandatory_clause_added', clause=m, version=L[m]['version']))
            notes.append(dict(rule='mandatory_clause_added', clauseId=m))
    order = {'general': 0, 'catastrophe': 1, 'claims': 2, 'security': 3, 'regulatory': 4, 'exclusion': 5}
    selected.sort(key=lambda s: (order[L[s['clauseId']]['category']], s['clauseId']))
    for s in selected:
        txt = L[s['clauseId']]['text']
        if s.get('parameters'): txt = txt.format(**s['parameters'])
        s['title'] = L[s['clauseId']]['title']; s['text'] = txt
    # Subjectivities
    subj = []
    for r in rules['subjectivityRules']:
        if r.get('whenOpenIssue') in req['openIssues']: subj.append(dict(source=r['whenOpenIssue'], text=r['text']))
        if r.get('whenImputedYear'):
            for y in req['imputedAccidentYears']: subj.append(dict(source=f'imputed_year_{y}', text=r['text'].format(year=y)))
    for s in subj: actions.append(dict(action='subjectivity_added', source=s['source']))
    status = 'AWAITING_UNDERWRITER_APPROVAL' if esc else 'READY_FOR_RELEASE'
    return dict(id=f"td-{req['treatyId']}-v1", docType='TermsDraft', partitionKey=req['partitionKey'], treatyId=req['treatyId'], createdAt=req.get('draftCreatedAt', DATE),
        schemaVersion='1.0.0', requestId=req['requestId'], correlationId=req['correlationId'], status=status, draftVersion='0.1',
        clauseLibraryVersion=lib['version'], draftingRulesVersion=rules['version'], umr=terms['umr'],
        layers=layers, premium=premium, clauses=selected, subjectivities=subj, changesVsSlip=changes,
        automaticActions=actions, escalations=esc, notifications=notes,
        document=dict(fileName=req['output']['fileName'], redlineBaseline=req['output']['redlineBaseline']),
        ourProposedWrittenLinePct=req['ourProposedWrittenLinePct'])

# ---------------- 2. Word generation ----------------
AUTHOR = 'Atlas Terms Drafting Agent'; DATE = '2026-11-08T11:10:00Z'; _id = [100]
def _rev(tag, text, deleted=False):
    _id[0] += 1
    el = OxmlElement(tag); el.set(qn('w:id'), str(_id[0])); el.set(qn('w:author'), AUTHOR); el.set(qn('w:date'), DATE)
    r = OxmlElement('w:r'); t = OxmlElement('w:delText' if deleted else 'w:t'); t.set(qn('xml:space'), 'preserve'); t.text = text
    r.append(t); el.append(r); return el
def tracked(par, old, new):
    """Write old -> new as a tracked deletion + insertion in paragraph par. Returns nothing; anchor comments on an extra run."""
    if old is not None: par._p.append(_rev('w:del', old, True))
    par._p.append(_rev('w:ins', new))
def inserted_paragraph(par):
    """Mark every run in the paragraph as a tracked insertion."""
    for r in list(par._p.findall(qn('w:r'))):
        _id[0] += 1; ins = OxmlElement('w:ins'); ins.set(qn('w:id'), str(_id[0])); ins.set(qn('w:author'), AUTHOR); ins.set(qn('w:date'), DATE)
        r.addprevious(ins); ins.append(r)
    rpr = par._p.get_or_add_pPr(); rp = OxmlElement('w:rPr'); _id[0] += 1
    i2 = OxmlElement('w:ins'); i2.set(qn('w:id'), str(_id[0])); i2.set(qn('w:author'), AUTHOR); i2.set(qn('w:date'), DATE); rp.append(i2); rpr.append(rp)

def comment(doc, run, text): doc.add_comment(run, text=text, author=AUTHOR, initials='ATD')

def kv_table(doc, rows):
    t = doc.add_table(rows=0, cols=2); t.style = 'Table Grid'; t.autofit = False
    t.columns[0].width = Cm(4); t.columns[1].width = Cm(12.6)
    for k, v in rows:
        c = t.add_row().cells; c[0].text = k; c[1].text = v
        c[0].paragraphs[0].runs[0].bold = True; c[0].width = Cm(4); c[1].width = Cm(12.6)
    return t

def build_docx(td, seed, path):
    terms = load(seed, '21_current_2027_treaty_terms_from_slip.json')
    global DATE
    DATE = td.get('createdAt', DATE)
    ced = terms['cedent']
    reinsured = f"{ced['name']}, {ced['city']}, Germany" + (f" ({ced['division']})" if ced.get('division') else '') + ", and its affiliated and subsidiary companies"
    doc = Document(); st = doc.styles['Normal']; st.font.name = 'Calibri'; st.font.size = Pt(10.5)
    sec = doc.sections[0]; sec.left_margin = sec.right_margin = Cm(2.2)
    sec.header.paragraphs[0].text = f"DRAFT - NOT FOR SIGNATURE  |  {td['umr']}  |  Draft v{td['draftVersion']}  |  Fictitious data for demonstration only"
    sec.header.paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.RIGHT
    doc.add_heading(terms.get('contractTitle', 'Property Catastrophe Excess of Loss Reinsurance Contract 2027'), 0)
    p = doc.add_paragraph(); r = p.add_run(f"Draft contract wording prepared by the Atlas Terms Drafting Agent from the broker slip (UMR {td['umr']}), "
        f"the underwriter's pricing decisions and clause library {td['clauseLibraryVersion']}. Changes against the slip are shown as tracked changes "
        f"with comments. Status: {td['status'].replace('_', ' ').lower()}."); r.italic = True
    doc.add_heading('Article 1 - Schedule', 1)
    kv_table(doc, [('Type', 'Property Catastrophe Excess of Loss Reinsurance, in four layers'),
        ('Reinsured', reinsured),
        ('Reinsurers', 'The reinsurers named in the signing schedule, each for its own proportion (see Several liability)'),
        ('Period', '12 months at 1 January 2027, both days inclusive, losses occurring during basis'),
        ('Territory', terms.get('territory', 'Germany, including incidental exposure in Austria and the Benelux not exceeding 5% of total sums insured')),
        ('Perils', terms.get('perils', 'Windstorm, hail, flood, storm surge, earthquake, snow pressure, tornado and other natural perils, as original')),
        ('Currency', 'EUR')])
    doc.add_heading('Article 2 - Limits, retentions and rates', 1)
    t = doc.add_table(rows=1, cols=7); t.style = 'Table Grid'
    for i, h in enumerate(['Layer', 'Limit (EUR m)', 'Excess of (EUR m)', 'Reinstatements', 'Rate on line', 'Deposit premium (EUR m)', 'Adjustment rate (% GNPI)']):
        t.rows[0].cells[i].text = h; t.rows[0].cells[i].paragraphs[0].runs[0].bold = True
    for l in td['layers']:
        c = t.add_row().cells
        c[0].text = l['layer']; c[1].text = eur_m(l['limit']); c[2].text = eur_m(l['attachment']); c[3].text = l['reinstatements']
        changed = l['agreedRateOnLine'] != l['slipRateOnLine']
        for j, (old, new) in ((4, (pct(l['slipRateOnLine']), pct(l['agreedRateOnLine']))), (5, (eur_m(l['slipDepositPremium']), eur_m(l['depositPremium']))),
                              (6, (pct(l['slipDepositPremium'] / td['premium']['gnpiEstimate']), pct(l['adjustmentRateOfGnpi'])))):
            par = c[j].paragraphs[0]
            if changed: tracked(par, old, new)
            else: par.add_run(new)
        if changed or l['agreedToTechnicalRatio'] < 0.95:
            run = c[4].paragraphs[0].add_run('')
            why = l['reason'] or ('Underwriter accepted the Technical Pricing counter-offer.' if changed else '')
            head = (f"Rate changed from slip {pct(l['slipRateOnLine'])} to {pct(l['agreedRateOnLine'])} ({l['underwriterAction']}). " if changed
                    else f"Rate kept at slip {pct(l['agreedRateOnLine'])} ({l['underwriterAction']}). ")
            msg = (head +
                   f"Technical ROL {pct(l['technicalRateOnLine'])}; agreed / technical = {l['agreedToTechnicalRatio']:.4f}. {why}")
            if l['agreedToTechnicalRatio'] < 0.95: msg += ' ESCALATION: below 95% of technical, senior underwriter referral required.'
            comment(doc, run, msg)
    pr = td['premium']
    doc.add_heading('Article 3 - Premium', 1)
    p = doc.add_paragraph('Deposit premium for 100% of the programme: EUR ')
    tracked(p, eur_m(pr['slipDepositPremiumTotal']), eur_m(pr['depositPremiumTotal'])); p.add_run(' million, adjustable on Gross Net Premium Income (GNPI) at the adjustment rates in Article 2. Estimated GNPI EUR ' + f"{pr['gnpiEstimate']/1e6:,.0f}" + ' million.')
    p = doc.add_paragraph('Minimum and deposit premium: 90% of the deposit premium, being EUR ')
    tracked(p, eur_m(round(pr['slipDepositPremiumTotal'] * 0.9)), eur_m(pr['minimumAndDeposit'])); p.add_run(' million.')
    doc.add_paragraph('Payable in four equal quarterly instalments at 1 January, 1 April, 1 July and 1 October 2027, with premium payment terms of 60 days. Adjustment within 90 days of expiry on the Reinsured\'s declared GNPI. Brokerage: 10% of premium.')
    doc.add_heading('Article 4 - Ultimate net loss and loss occurrence', 1)
    doc.add_paragraph('Ultimate net loss includes loss adjustment expenses and excludes the Reinsured\'s internal staff costs. Losses in other currencies are converted at the rate of exchange used in the Reinsured\'s books.')
    doc.add_heading('Article 5 - Conditions and exclusions', 1)
    acts = {a.get('clause') or a.get('toClause'): a for a in td['automaticActions'] if a['action'] in ('mandatory_clause_added', 'withdrawn_clause_replaced')}
    escd = {e['clauseId']: e for e in td['escalations'] if e.get('clauseId')}
    for n, cl in enumerate(td['clauses'], 1):
        h = doc.add_paragraph(); hr = h.add_run(f"5.{n}  {cl['title']}  [{cl['clauseId']} v{cl['version']}]"); hr.bold = True
        body = doc.add_paragraph(cl['text'])
        if cl['source'] == 'mandatory_added':
            inserted_paragraph(h); inserted_paragraph(body)
            comment(doc, hr, f"Added automatically: {cl['clauseId']} v{cl['version']} is mandatory under drafting rules {td['draftingRulesVersion']} and was not referenced in the slip.")
        elif cl['source'] == 'replacement':
            inserted_paragraph(h); inserted_paragraph(body)
            comment(doc, hr, f"Replaced {cl['replaces']}: withdrawn by Group Legal on 2026-06-30. Substituted with {cl['clauseId']} v{cl['version']} from clause library {td['clauseLibraryVersion']}.")
        if cl['clauseId'] in escd:
            e = escd[cl['clauseId']]
            comment(doc, hr, f"ESCALATION: non-standard clause. The slip uses {cl['clauseId']} instead of the house standard {e.get('standardAlternative')}. {e.get('note') or ''} Underwriter approval and Group Legal sign-off required before release.")
    doc.add_heading('Article 6 - Subjectivities', 1)
    for s in td['subjectivities']:
        p = doc.add_paragraph(s['text'], style='List Number'); inserted_paragraph(p)
        comment(doc, p.runs[0] if p.runs else p.add_run(''), f"Added automatically from open issue: {s['source']}.")
    doc.add_heading('Article 7 - Security, regulatory and subscription', 1)
    doc.add_paragraph('Reinsurer security: minimum S&P rating of A- or equivalent. Regulatory regime of the Reinsured: Solvency II, supervised by BaFin. Reinsurers outside the EEA to confirm equivalence or collateral arrangements. Claims agreement: slip leader plus the second-largest line for claims above EUR ' + f"{terms.get('claimsAgreementThreshold', 10e6)/1e6:,.0f}" + ' million.')
    doc.add_heading('Appendix - Deviation summary', 1)
    t = doc.add_table(rows=1, cols=4); t.style = 'Table Grid'
    for i, h in enumerate(['Item', 'Type', 'Detail', 'Status']):
        t.rows[0].cells[i].text = h; t.rows[0].cells[i].paragraphs[0].runs[0].bold = True
    def row(a, b, c_, d):
        c = t.add_row().cells; c[0].text = a; c[1].text = b; c[2].text = c_; c[3].text = d
    for e in td['escalations']:
        if e['rule'] == 'rate_below_technical_authority':
            row(e['layer'], 'Escalation: rate below technical', f"Agreed {pct(e['agreed'])} vs technical {pct(e['technical'])} (ratio {e['ratio']:.4f})", 'Awaiting senior underwriter')
        elif e['rule'] == 'non_standard_clause':
            row(e['clauseId'], 'Escalation: non-standard clause', f"House standard is {e['standardAlternative']}", 'Awaiting underwriter and Legal')
        else: row(e.get('clauseId', ''), 'Escalation: ' + e['rule'], json.dumps(e), 'Awaiting review')
    for nn in td['notifications']:
        if nn['rule'] == 'rate_below_technical_within_authority': row(nn['layer'], 'Note: rate below technical', f"Ratio {nn['ratio']:.4f}, within authority", 'For information')
        elif nn['rule'] == 'withdrawn_clause_replaced': row(nn['fromClause'], 'Automatic: clause replaced', f"Replaced by {nn['toClause']}", 'Done')
        elif nn['rule'] == 'mandatory_clause_added': row(nn['clauseId'], 'Automatic: mandatory clause added', 'Missing from slip', 'Done')
    doc.add_heading('Approval', 1)
    kv_table(doc, [('Prepared by', 'Atlas Terms Drafting Agent (L3)'), ('Underwriter approval', ''), ('Senior underwriter referral', ''), ('Group Legal sign-off', ''), ('Date', '')])
    doc.save(path)

if __name__ == '__main__':
    seed, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
    td = build_terms_draft(seed)
    json.dump(td, open(os.path.join(out, 'terms_draft.json'), 'w'), indent=2)
    build_docx(td, seed, os.path.join(out, td['document']['fileName']))
    print(json.dumps(dict(status=td['status'], escalations=len(td['escalations']), notifications=len(td['notifications']), premium=td['premium']), indent=2))
