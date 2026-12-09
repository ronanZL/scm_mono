#!/usr/bin/env python3
"""Behavioral tests for portable reports; isolated synthetic fixture only."""
import copy,json,tempfile,unittest
from pathlib import Path
from report_tool import load_request,build,recheck
from report_renderer import render_all
from event_model import pool_calibrations
BASE=Path(__file__).resolve().parent.parent

class ReportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.input=load_request(BASE/'examples/report_request.json');cls.result=build(cls.input)
        cls.golden=json.loads((BASE/'examples/golden_expected.json').read_text())
    def compare(self,a,b):
        if isinstance(a,dict):
            self.assertEqual(set(a),set(b))
            for k in a:self.compare(a[k],b[k])
        elif isinstance(a,list):
            self.assertEqual(len(a),len(b))
            for x,y in zip(a,b):self.compare(x,y)
        elif isinstance(a,(float,int)) and not isinstance(a,bool):self.assertAlmostEqual(a,b,places=8)
        else:self.assertEqual(a,b)
    def test_current_result_reproduction(self):
        for k in ['daily','coefficient_library','historical_calibration']:self.compare(self.result[k],self.golden[k])
        actual=[{k:x[k] for k in self.golden['half_hours'][0]} for x in self.result['half_hours']]
        self.compare(actual,self.golden['half_hours'])
    def test_recompute_input_and_output(self):self.assertEqual(recheck(self.result),self.result)
    def test_tampered_output_rejected(self):
        r=copy.deepcopy(self.result);r['daily'][0]['adjusted']['guests']+=1
        with self.assertRaises(ValueError):recheck(r)
    def test_no_assumption_permission_rejected(self):
        b=copy.deepcopy(self.input);b['allow_reference_assumptions']=False
        with self.assertRaises(ValueError):build(b)
    def test_no_data_authorization_rejected(self):
        b=copy.deepcopy(self.input);b['authorized']=False
        with self.assertRaises(ValueError):build(b)
    def test_unknown_target_event_case_rejected(self):
        b=copy.deepcopy(self.input);b['event_cases'].pop('EV-019')
        with self.assertRaises(ValueError):build(b)
    def test_duplicate_causal_group_rejected(self):
        b=copy.deepcopy(self.input)
        for ev in b['dataset']['operating_events']:
            if ev['event_id']=='EV-021':ev['causal_group']='EV-019'
        with self.assertRaises(ValueError):build(b)
    def test_historical_future_information_rejected(self):
        b=copy.deepcopy(self.input);b['data_as_of']='2026-09-14T05:00:00+08:00'
        with self.assertRaises(ValueError):build(b)
    def test_history_dataset_series_mismatch_rejected(self):
        b=copy.deepcopy(self.input);b['dataset']['half_hour_records'][0]['dine_in_guests']+=1
        with self.assertRaises(ValueError):build(b)
    def test_conditioned_reference_is_explicit(self):
        b=copy.deepcopy(self.input);b['allow_conditioned_reference']=False
        with self.assertRaises(ValueError):build(b)
    def test_reference_parameter_changes_real_forecast(self):
        b=copy.deepcopy(self.input)
        for c in b['priors']['cases']:
            if c['case_id']=='heavy_rain':c['prior_percent'][0]=-5
        r=build(b)
        old=next(x for x in self.result['daily'] if x['channel']=='dine_in' and x['date']=='2026-09-16')
        new=next(x for x in r['daily'] if x['channel']=='dine_in' and x['date']=='2026-09-16')
        self.assertGreater(new['adjusted']['guests'],old['adjusted']['guests'])
    def test_changed_dates_and_name_reach_report(self):
        b=copy.deepcopy(self.input);b['forecast_start']='2026-09-15';b['forecast_end']='2026-09-21';b['dataset']['profile']['store_name']='另一家验证门店'
        r=build(b);self.assertEqual([x['date'] for x in r['daily'] if x['channel']=='dine_in'][0],'2026-09-15')
        with tempfile.TemporaryDirectory() as tmp:
            render_all(r,Path(tmp),['dine_in']);text=(Path(tmp)/'堂食预测.html').read_text()
            self.assertIn('另一家验证门店',text);self.assertIn('2026-09-15 至 2026-09-21',text)
            self.assertNotIn('href="外卖预测.html"',text)
    def test_single_channel_and_same_version_markdown(self):
        b=copy.deepcopy(self.input);b['channels']=['delivery'];r=build(b)
        self.assertEqual({x['channel'] for x in r['daily']},{'delivery'})
        with tempfile.TemporaryDirectory() as tmp:
            render_all(r,Path(tmp),['delivery']);p=Path(tmp)
            self.assertFalse((p/'堂食预测.html').exists());self.assertTrue((p/'经营事件影响参考表.csv').exists())
            md=(p/'外卖预测.md').read_text();total=sum(x['adjusted']['orders'] for x in r['daily'])
            self.assertTrue(all(str(x['adjusted']['orders']) in md for x in r['daily']));self.assertGreater(total,0)
    def test_arithmetic_reconciles_all_metrics(self):
        for d in self.result['daily']:
            for k in ['guests','orders','revenue']:
                actual=d['baseline'][k]+sum(e[k] for e in d['effects'].values())+d['capacity_effect'][k]+d['rounding_effect'][k]
                self.assertAlmostEqual(actual,d['adjusted'][k],places=7)
                parts=[x for x in self.result['half_hours'] if x['channel']==d['channel'] and x['date']==d['date']]
                self.assertAlmostEqual(sum(x['adjusted'][k] for x in parts),d['adjusted'][k],places=7)
    def test_changed_format_changes_reference_effect(self):
        b=copy.deepcopy(self.input);b['format']='快餐'
        r=build(b);old=next(e for e in self.result['event_models'] if e['event_id']=='EV-023' and e['channel']=='dine_in');new=next(e for e in r['event_models'] if e['event_id']=='EV-023' and e['channel']=='dine_in')
        self.assertGreater(new['rates']['guests'],old['rates']['guests'])
    def test_daily_history_reconciliation_rejected(self):
        b=copy.deepcopy(self.input);b['dataset']['daily_reports'][0]['dine_in_guests']+=1
        with self.assertRaises(ValueError):build(b)
    def test_multiple_independent_episode_pool(self):
        c=copy.deepcopy(next(c for c in self.result['historical_calibration'] if c['event_id']=='EV-015' and c['channel']=='dine_in'))
        other=copy.deepcopy(c);other['event_id']='RAIN-SECOND';other['pairs'][0]['date']='2026-07-30'
        pooled=pool_calibrations([c,other]);self.assertEqual(pooled['n_event_days'],2);self.assertEqual(pooled['independent_episode_count'],2)
        self.assertAlmostEqual(pooled['summary']['guests']['rate'],c['summary']['guests']['rate'])
        with self.assertRaises(ValueError):pool_calibrations([c,c])
    def test_target_event_must_exist_in_native_inputs(self):
        b=copy.deepcopy(self.input);event=copy.deepcopy(next(e for e in b['dataset']['operating_events'] if e['event_id']=='EV-021'));event['event_id']='NEW-TARGET';event['causal_group']='NEW-TARGET';b['dataset']['operating_events'].append(event);b['event_cases']['NEW-TARGET']='competitor'
        with self.assertRaises(ValueError):build(b)
    def test_declared_metadata_and_numeric_references(self):
        self.assertEqual(self.result['report_mode'],'reference_scenario');self.assertTrue(self.result['synthetic'])
        self.assertEqual(len(self.result['coefficient_library']),140)
        self.assertEqual(len({r['subtype'] for r in self.input['priors']['cases']}),23)

if __name__=='__main__':unittest.main(verbosity=2)
