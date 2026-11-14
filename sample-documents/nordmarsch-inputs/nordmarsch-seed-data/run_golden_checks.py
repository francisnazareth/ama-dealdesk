"""Re-runs the reference engines on this folder and compares with the expected (golden) files.
Usage: python run_golden_checks.py   (run from inside this folder; needs python-docx)"""
import json, os, subprocess, sys, tempfile, importlib.util
HERE = os.path.dirname(os.path.abspath(__file__)); ok = True
def load(f): return json.load(open(os.path.join(HERE, f)))
def check(name, a, b):
    global ok
    same = json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True); ok &= same
    print(f"{'PASS' if same else 'FAIL'}  {name}")
# Pricing
spec = importlib.util.spec_from_file_location('pr', os.path.join(HERE, 'reference_pricer.py')); pr = importlib.util.module_from_spec(spec); spec.loader.exec_module(pr)
req, a = load('50_technical_pricing_request.json'), load('51_pricing_assumptions.json')
t, c, l = load('21_current_2027_treaty_terms_from_slip.json'), load('22_current_2027_cat_model_results_from_intake.json'), load('23_current_2027_loss_history_from_intake.json')
res = pr.price(req, t, c, l, a); exp = load('95_expected_pricing_result.json')
check('Technical pricing: layers', res['layers'], exp['layers']); check('Technical pricing: programme', res['programme'], exp['programme'])
check('Technical pricing: rate change vs prior', pr.rate_change(t, load('10_prior_2026_bound_treaty_terms.json'), c, load('12_prior_2026_cat_model_results.json')), exp['rateChangeVsPrior'])
# Terms drafting
out = tempfile.mkdtemp(); subprocess.run([sys.executable, os.path.join(HERE, 'reference_drafter.py'), HERE, out], check=True, capture_output=True)
check('Terms drafting: TermsDraft', json.load(open(os.path.join(out, 'terms_draft.json'))), load('97_expected_terms_draft.json'))
# Governance
out2 = tempfile.mkdtemp(); subprocess.run([sys.executable, os.path.join(HERE, 'reference_governor.py'), HERE, out2], check=True, capture_output=True)
check('Model governance: result', json.load(open(os.path.join(out2, 'governance_result.json'))), load('99_expected_governance_result.json'))
print('ALL PASS' if ok else 'SOME CHECKS FAILED'); sys.exit(0 if ok else 1)
