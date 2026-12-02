"""Write ../out/TRUCKNARC_payout_forecast.xlsx from ../work/forecast.pkl + backtest outputs."""
import warnings; warnings.filterwarnings('ignore')
import pandas as pd, numpy as np
from openpyxl import load_workbook; from openpyxl.drawing.image import Image; from openpyxl.styles import Font, PatternFill
from tn_forecast import calib_plot
from tn_data import load_sheets, NOW
OUTX = '../out/TRUCKNARC_payout_forecast.xlsx'
def main():
    R = pd.read_pickle('../work/forecast.pkl'); S = R['summary']; it = R['it']
    calib_plot('../out/calibration.png')
    bt = pd.read_csv('../work/backtest_dollars.csv').drop(columns=['by_state'], errors='ignore')
    br = pd.read_csv('../work/backtest_brier.csv'); ab = pd.read_csv('../work/ablation.csv')
    c, p, r, dq, sp = load_sheets()
    rec = p.merge(it[it.route == 'DEP'][['summons', 'identity', 'company', 'result', 'penalty', 'paid_amount', 'late_fees']], on='summons', how='left')
    rec['stated_rule_25pct_of_penalty'] = 0.25 * rec.penalty
    rec['observed_rule_25pct_of_min(paid,penalty)'] = 0.25 * np.minimum(rec.paid_amount, rec.penalty)
    rec['diff_vs_observed_rule'] = (rec.paid_to_me - rec['observed_rule_25pct_of_min(paid,penalty)']).round(2)
    rec['explanation'] = np.select([rec.diff_vs_observed_rule.abs() >= 0.01, (rec.paid_to_me - rec.stated_rule_25pct_of_penalty).abs() >= 0.01],
        ['Odd cents: DEP paid slightly more than 25% of collected', 'Respondent paid less than the penalty (partial/reduced default payment); DEP paid 25% of what was collected'], 'OK under both rules')
    yr = pd.DataFrame([{'year': y, 'route': r_, 'expected': v[0], 'P10': v[1], 'P90': v[2]} for (r_, y), v in R['yearly'].items()])
    tot_y = yr.groupby('year').expected.sum()
    summ = pd.DataFrame([['Forecast date', str(NOW.date())], ['Expected cash still to come (all routes)', round(S['expected_total'])],
        ['Range P10 - P90', f"${S['P10']:,.0f} - ${S['P90']:,.0f}"], ['  DEP route (25%)', round(S['DEP'])], ['  Self-pursue (50%, assumption)', round(S['SELF'])],
        ['Already received from DEP to date', round(S['received_to_date'])], ['Active items forecast', S['items']],
        ['DEP has paid requests dated through', str(S['frontier'].date())], ['Median recent request-to-payment wait (days)', S['dep_lag_recent']]]
        + [[f'Expected in {y}', round(v)] for y, v in tot_y.items() if v > 1], columns=['metric', 'value'])
    assume = pd.read_csv('assumptions.csv')
    with pd.ExcelWriter(OUTX, engine='openpyxl') as w:
        summ.to_excel(w, sheet_name='Summary', index=False)
        R['by_stage'].reset_index().rename(columns={'index': 'stage'}).round(0).to_excel(w, sheet_name='Summary', index=False, startrow=len(summ) + 2)
        R['item'].to_excel(w, sheet_name='Per-item forecast', index=False)
        m = R['monthly'].pivot(index='month', columns='route', values='expected').fillna(0); m['Total'] = m.sum(1)
        m[m.Total > 0.5].round(0).reset_index().to_excel(w, sheet_name='By month', index=False)
        yr.round(0).to_excel(w, sheet_name='By year & route', index=False)
        R['action'].to_excel(w, sheet_name='ACTION - request now', index=False)
        R['stragglers'].to_excel(w, sheet_name='Follow up (DEP skipped)', index=False)
        R['dq'].to_excel(w, sheet_name='Data quality', index=False)
        rec.to_excel(w, sheet_name='Paid reconciliation', index=False)
        bt.to_excel(w, sheet_name='Backtest $', index=False); br.to_excel(w, sheet_name='Backtest Brier', index=False)
        ab.round(4).to_excel(w, sheet_name='Lens ablations', index=False); assume.to_excel(w, sheet_name='Assumptions', index=False)
        try:
            ci = pd.read_pickle('../work/cw_insights.pkl'); row = 0
            for title, key in [('DEP issuance backlog, all citizen filers (by violation quarter)', 'back'), ('You vs all other citizen filers (hearing 300+ days ago)', 'vs'),
                               ('Other citizens: share of respondents paid, by time since hearing', 'curve'), ('Other citizens: outcomes by respondent fleet size', 'fleet')]:
                pd.DataFrame({title: []}).to_excel(w, sheet_name='Citywide insights', index=False, startrow=row)
                ci[key].to_excel(w, sheet_name='Citywide insights', index=False, startrow=row + 1); row += len(ci[key]) + 4
        except FileNotFoundError: pass
    wb = load_workbook(OUTX)
    for ws in wb.worksheets:
        for c_ in ws[1]: c_.font = Font(bold=True); c_.fill = PatternFill('solid', fgColor='E8EEF6')
        ws.freeze_panes = 'A2'
        for col in ws.columns:
            L = max((len(str(x.value)) for x in list(col)[:200] if x.value is not None), default=8)
            ws.column_dimensions[col[0].column_letter].width = min(max(10, L + 2), 60)
    wb.create_sheet('Calibration').add_image(Image('../out/calibration.png'), 'A1'); wb.save(OUTX)
if __name__ == '__main__': main()
