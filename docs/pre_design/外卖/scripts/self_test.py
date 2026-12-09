#!/usr/bin/env python3
"""Observable regression cases; all data are explicitly synthetic."""
import copy
import json
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

import forecast_tool as f


def example():
    p=f.profile(); delivery=p['channel']=='delivery'; ref=date(2026,9,13)
    request={'conversation_date':'2026-09-14','timezone':'Asia/Shanghai',
             'forecast_start_date':'2026-09-15','forecast_end_date':'2026-09-21','primary_target_date':'2026-09-15',
             'reference_end_date':ref.isoformat(),'data_complete_through':ref.isoformat(),'data_as_of':'2026-09-14T08:00:00+08:00',
             'primary_reference_days':14,'candidate_lookback_days':56,'channel':p['channel'],'metric':p['metrics'][0],
             'platform':'example-delivery' if delivery else 'onsite','platform_members':['example-delivery'] if delivery else ['onsite'],
             'time_basis':'order_time' if delivery else 'arrival_time','regime_id':'stable-2026',
             'counting_rule':'模拟：按下单时段归属、最终完成配送的订单，排除自提和补送' if delivery else '模拟：实际就餐人次，含儿童，排除员工餐与外带，加单转台去重',
             'reference_data_source':'SYNTHETIC-DEMO-NOT-REAL','include_same_weekday_comparison':True,
             'slot':{'slot_id':'lunch-1130' if delivery else 'dinner','label':'午餐11:30–12:00' if delivery else '晚餐18:00–20:00',
                     'start_minute':690 if delivery else 1080,'end_minute':720 if delivery else 1200}}
    scope={'scope_type':'store','scope_id':'demo-store','scope_name':'模拟门店（非真实经营数据）','store_ids':['demo-store'],
           'aggregation_method':'single_store','lifecycle':'established'}
    dims={k:request[k] for k in f.DIMENSIONS if k not in ['scope_id','slot_id']}
    dims.update(scope_id=scope['scope_id'],slot_id=request['slot']['slot_id'])
    history=[]
    for i in range(56):
        d=ref-timedelta(days=55-i); value=100+d.weekday()*7+i%5
        h=dict(dims,business_date=d.isoformat(),actual_value=value,data_complete=True,count_reliable=True,
               business_status='open',capacity_constrained=False,event_free=True,data_source='SYNTHETIC-DEMO-NOT-REAL',
               source_record_id=f'demo-{i}',observed_at=d.isoformat()+'T23:59:59+08:00',revenue=value*80,
               financial_scope_aligned=True)
        h['average_order_value' if delivery else 'per_guest_spend']=80
        history.append(h)
    checks=[{'event_type':et,'connection_status':'connected','check_status':'checked','scope_ids':scope['store_ids'],
             'channel':request['channel'],'platform':request['platform'],'slot_id':request['slot']['slot_id'],
             'query_start_at':'2026-07-20T00:00:00+08:00','query_end_at':'2026-09-22T00:00:00+08:00',
             'checked_at':request['data_as_of'],'records_found':0,'source':'SYNTHETIC-EVENT-REGISTER'} for et in f.EVENT_TYPES]
    residuals=[]
    for i in range(20):
        target=ref-timedelta(days=i*7); reference=target-timedelta(days=2); residual=(i%7)-3
        residuals.append(dict(dims,target_date=target.isoformat(),reference_end_date=reference.isoformat(),
                             forecast_issued_at=(reference+timedelta(days=1)).isoformat()+'T08:00:00+08:00',
                             actual_observed_at=target.isoformat()+'T23:59:59+08:00',model_version=f.VERSION,
                             forecast_mode='verified',actual_value=120+residual,predicted_value=120,residual=residual,source='SYNTHETIC-ROLLING-BACKTEST'))
    return {'schema_version':'3.0','authorized':True,'request':request,'scope':scope,'history':history,
            'target_status':{d:{'status':'open','source':'SYNTHETIC-STORE-CALENDAR','known_at':request['data_as_of']} for d in f.days(date(2026,9,15),date(2026,9,21))},
            'event_source_checks':checks,'operating_events':[],'target_adjustments':[],'backtest_residuals':residuals,'calendar_overrides':{}}


def event(data, ds='2026-09-15', channel=None, slot=None, status='confirmed'):
    r=data['request']
    ev={'event_id':'rain-1','event_type':'channel_weather_regulatory','event_name':'模拟降雨事件',
        'scope_ids':data['scope']['store_ids'],'affected_channels':[channel or r['channel']],
        'platforms':r['platform_members'],'slot_ids':[slot or r['slot']['slot_id']],
        'start_at':ds+'T00:00:00+08:00','end_at':(date.fromisoformat(ds)+timedelta(days=1)).isoformat()+'T00:00:00+08:00',
        'status':status,'evidence_quality':'high','source':'SYNTHETIC-WEATHER','known_at':r['data_as_of'],
        'causal_group':'rain-1','impact_mechanism':'mixed','expected_direction':'unknown'}
    data['operating_events'].append(ev)
    if (channel is None or channel == r['channel']) and (slot is None or slot == r['slot']['slot_id']):
        data['event_source_checks'][-1]['records_found']+=1
    return ev


def adjustment(data, method='rate', value=.1):
    r=data['request']; ev=data['operating_events'][0]
    dims={k:r[k] for k in f.DIMENSIONS if k not in ['scope_id','slot_id']}
    dims.update(scope_id=data['scope']['scope_id'],slot_id=r['slot']['slot_id'])
    adj=dict(dims,adjustment_id='adj-1',target_date='2026-09-15',event_ids=[ev['event_id']],causal_group=ev['causal_group'],
             method=method,value=value,evidence_quality='high',source='SYNTHETIC-EVIDENCE',known_at=r['data_as_of'],
             basis='matched_history',sample_count=3,basis_detail='模拟：多个同口径可比观测汇总，不用于真实预测')
    if method=='capacity_cap': adj['basis']='verified_capacity'
    data['target_adjustments'].append(adj)
    return adj


class ForecastTests(unittest.TestCase):
    def setUp(self): self.data=example()
    def result(self): return f.build_result(self.data)
    def primary(self): return self.result()['traffic_forecast'][0]
    def rejects(self):
        with self.assertRaises(f.InputError): self.result()

    def test_weighted_point_is_reproducible(self):
        row=self.primary(); refs=row['reference_days']
        expected=sum(v['actual_value']*v['weight'] for v in refs)/sum(v['weight'] for v in refs)
        self.assertEqual(row['predicted_value'],f.rounded(expected)); self.assertEqual(row['confidence'],'high')
        self.assertTrue(f.validate_result(self.result()))
    def test_weights_keep_calendar_positions(self):
        row=self.primary(); self.assertEqual(row['calculation_trace']['weights'],[2,9,16,23,30,37,44,51])
    def test_reference_calendar_has_fourteen_positions(self): self.assertEqual(len(self.result()['reference_calendar']),14)
    def test_missing_primary_day_is_kept_and_provisional(self):
        self.data['history'].pop(); result=self.result()
        self.assertIsNone(result['reference_calendar'][-1]['actual_value']); self.assertEqual(result['traffic_forecast'][0]['forecast_mode'],'provisional')
    def test_channel_cannot_be_relabelled(self): self.data['history'][0]['channel']='wrong'; self.rejects()
    def test_slot_cannot_be_relabelled(self): self.data['history'][0]['slot_id']='all_day'; self.rejects()
    def test_time_basis_cannot_be_relabelled(self): self.data['history'][0]['time_basis']='wrong'; self.rejects()
    def test_duplicate_date_blocks(self): self.data['history'].append(copy.deepcopy(self.data['history'][0])); self.rejects()
    def test_nan_count_rejected_from_baseline(self):
        self.data['history'][-1]['actual_value']=float('nan')
        self.rejects()
    def test_fractional_people_excluded(self):
        self.data['history'][-1]['actual_value']=1.5
        self.assertIn('invalid_count',self.result()['reference_calendar'][-1]['exclusion_reasons'])
    def test_non_iso_date_blocks(self): self.data['history'][0]['business_date']='20260901'; self.rejects()
    def test_ordinary_calendar_override_cannot_change_weekday(self):
        self.data['calendar_overrides']['2026-09-15']={'calendar_day_type':'friday','source':'demo','known_at':self.data['request']['data_as_of']}; self.rejects()
    def test_future_actual_blocks(self): self.data['history'][0]['observed_at']='2027-01-01T00:00:00+08:00'; self.rejects()
    def test_incomplete_time_blocks(self): self.data['history'][0]['observed_at']=self.data['history'][0]['business_date']+'T00:01:00+08:00'; self.rejects()
    def test_authorization_absent_returns_no_forecast(self): self.data['authorized']=False; self.assertIsNone(self.primary()['predicted_value'])
    def test_new_store_not_forecasted(self): self.data['scope']['lifecycle']='new'; self.assertIsNone(self.primary()['predicted_value'])
    def test_unknown_target_status_not_zero(self): self.data['target_status'].pop('2026-09-15'); self.assertIsNone(self.primary()['predicted_value'])
    def test_verified_closure_is_explicit_zero(self):
        self.data['target_status']['2026-09-15']['status']='closed'; row=self.primary()
        self.assertEqual(row['predicted_value'],0); self.assertEqual(row['status'],'confirmed_closed')
    def test_normal_zero_is_valid_business_data(self):
        for h in self.data['history']: h['actual_value']=0; h['revenue']=0
        self.assertEqual(self.primary()['predicted_value'],0); self.assertEqual(self.primary()['status'],'forecasted')
    def test_all_missing_is_not_zero_total(self): self.data['history']=[]; self.assertIsNone(self.result()['summary']['forecast_total'])
    def test_missing_day_breaks_adjacent_change(self):
        self.data['target_status'].pop('2026-09-16'); result=self.result()
        change=result['summary']['max_adjacent_day_change']; self.assertNotEqual(change['from_date'],'2026-09-15')
        self.assertIsNone(result['summary']['forecast_total']); self.assertIsNotNone(result['summary']['partial_total'])
    def test_unknown_event_source_is_provisional(self): self.data['event_source_checks']=[]; self.assertEqual(self.primary()['forecast_mode'],'provisional')
    def test_partial_query_cannot_verify_target(self):
        self.data['event_source_checks'][0]['query_end_at']='2026-09-14T00:00:00+08:00'; self.assertEqual(self.primary()['forecast_mode'],'provisional')
    def test_source_wrong_store_is_not_full_coverage(self):
        self.data['event_source_checks'][0]['scope_ids']=['other']; self.assertEqual(self.primary()['forecast_mode'],'provisional')
    def test_unresolved_source_records_are_not_clear(self):
        self.data['event_source_checks'][0]['records_found']=1; self.assertEqual(self.primary()['forecast_mode'],'provisional')
        self.assertIn('尚未说明',f.render_markdown(self.result()))
    def test_duplicate_source_type_blocks(self): self.data['event_source_checks'].append(copy.deepcopy(self.data['event_source_checks'][0])); self.rejects()
    def test_real_event_cannot_claim_zero_records(self): event(self.data); self.data['event_source_checks'][-1]['records_found']=0; self.rejects()
    def test_unquantified_rain_has_no_invented_multiplier(self):
        expected=self.primary()['predicted_value']; event(self.data); row=self.primary()
        self.assertEqual(row['predicted_value'],expected); self.assertEqual(row['forecast_mode'],'provisional')
    def test_event_on_other_channel_does_not_change_target(self):
        event(self.data,channel='delivery' if self.data['request']['channel']=='dine_in' else 'dine_in'); self.assertEqual(self.primary()['forecast_mode'],'verified')
    def test_event_on_other_slot_does_not_change_target(self): event(self.data,slot='other'); self.assertEqual(self.primary()['forecast_mode'],'verified')
    def test_cancelled_event_not_applied(self): event(self.data,status='cancelled'); self.assertEqual(self.primary()['forecast_mode'],'verified')
    def test_historical_event_is_removed_even_if_flag_says_clear(self):
        event(self.data,ds='2026-09-08'); self.assertNotIn('2026-09-08',self.primary()['calculation_trace']['used_dates'])
    def test_historical_plan_is_not_claimed_as_confirmed(self):
        event(self.data,ds='2026-09-08',status='planned')
        h=next(h for h in self.result()['reference_calendar'] if h['business_date']=='2026-09-08')
        self.assertIsNone(h['event_free']); self.assertIn('historical_event_not_confirmed',h['exclusion_reasons'])
    def test_capacity_constrained_history_is_excluded(self):
        self.data['history'][-6]['capacity_constrained']=True; self.assertNotIn(self.data['history'][-6]['business_date'],self.primary()['calculation_trace']['used_dates'])
    def test_unknown_capacity_is_provisional_not_invented(self):
        for h in self.data['history']: h.pop('capacity_constrained')
        self.assertEqual(self.primary()['forecast_mode'],'provisional'); self.assertIsNotNone(self.primary()['predicted_value'])
    def test_rate_is_evidence_based(self):
        baseline=self.primary()['baseline_raw']; event(self.data); adjustment(self.data)
        self.assertEqual(self.primary()['predicted_value'],f.rounded(baseline*1.1))
    def test_capacity_applied_after_rate_not_rounded_above_limit(self):
        event(self.data); adjustment(self.data,'capacity_cap',90.7); self.assertEqual(self.primary()['predicted_value'],90)
    def test_independent_rate_then_capacity(self):
        baseline=self.primary()['baseline_raw']; ev=event(self.data); adjustment(self.data,value=.2)
        second=copy.deepcopy(ev); second.update(event_id='capacity-2',causal_group='capacity-2',impact_mechanism='capacity')
        self.data['operating_events'].append(second); self.data['event_source_checks'][-1]['records_found']=2
        cap=copy.deepcopy(self.data['target_adjustments'][0]); cap.update(adjustment_id='cap-2',event_ids=['capacity-2'],causal_group='capacity-2',method='capacity_cap',basis='verified_capacity',value=90)
        self.data['target_adjustments'].append(cap); row=self.primary()
        self.assertEqual(row['predicted_value'],90); self.assertAlmostEqual(row['calculation_trace']['before_capacity_limit'],baseline*1.2)
    def test_capacity_evidence_cannot_masquerade_as_rate(self):
        event(self.data); adjustment(self.data)['basis']='verified_capacity'; self.rejects()
    def test_low_quality_adjustment_blocks(self): event(self.data); adjustment(self.data)['evidence_quality']='low'; self.rejects()
    def test_single_event_observation_not_future_rate(self): event(self.data); adjustment(self.data)['sample_count']=1; self.rejects()
    def test_same_cause_cannot_double_count(self):
        event(self.data); adj=adjustment(self.data); twin=copy.deepcopy(adj); twin['adjustment_id']='adj-2'; self.data['target_adjustments'].append(twin); self.rejects()
    def test_future_adjustment_evidence_blocks(self): event(self.data); adjustment(self.data)['known_at']='2026-09-20T00:00:00+08:00'; self.rejects()
    def test_net_booking_subtracts_existing_and_displaced(self):
        baseline=self.primary()['baseline_raw']; event(self.data); adj=adjustment(self.data,'net_increment',7)
        adj.update(basis='booking_net_increment',net_components={'confirmed_units':20,'fulfillment_probability':.9,'baseline_included_units':8,'displaced_units':3})
        self.assertEqual(self.primary()['predicted_value'],f.rounded(baseline+7))
        adj['value']=20; self.rejects()
    def test_special_history_never_enters_ordinary_pool(self):
        self.data['calendar_overrides']['2026-09-08']={'calendar_day_type':'statutory_holiday','comparison_group':'holiday-A','source':'demo','known_at':self.data['request']['data_as_of']}
        self.assertNotIn('2026-09-08',self.primary()['calculation_trace']['used_dates'])
    def test_special_target_cannot_use_ordinary_comparison(self):
        self.data['calendar_overrides']['2026-09-15']={'calendar_day_type':'statutory_holiday','comparison_group':'holiday-A','source':'demo','known_at':self.data['request']['data_as_of']}
        self.assertIsNone(self.primary()['predicted_value']); self.assertIsNone(self.result()['same_weekday_comparison_forecast'][0]['predicted_value'])
    def test_calendar_without_evidence_blocks(self): self.data['calendar_overrides']['2026-09-15']={'calendar_day_type':'statutory_holiday'}; self.rejects()
    def test_interval_uses_only_matching_horizon(self):
        rows=self.result()['traffic_forecast']; self.assertEqual(rows[0]['residual_count'],20); self.assertIsNotNone(rows[0]['prediction_low']); self.assertIsNone(rows[1]['prediction_low'])
    def test_bare_residuals_do_not_create_interval(self): self.data['backtest_residuals']=[1]*20; self.assertIsNone(self.primary()['prediction_low'])
    def test_duplicate_residuals_do_not_inflate_count(self):
        self.data['backtest_residuals']=[self.data['backtest_residuals'][0]]*20; self.assertEqual(self.primary()['residual_count'],1)
    def test_future_residual_actual_not_used(self):
        for row in self.data['backtest_residuals']: row['actual_observed_at']='2027-01-01T00:00:00+08:00'
        self.assertIsNone(self.primary()['prediction_low'])
    def test_wrong_slot_residual_not_used(self):
        for row in self.data['backtest_residuals']: row['slot_id']='all_day'
        self.assertIsNone(self.primary()['prediction_low'])
    def test_comparison_has_four_samples_and_independent_weights(self):
        row=self.result()['same_weekday_comparison_forecast'][0]; self.assertEqual(row['calculation_trace']['weights'],[1,2,3,4])
    def test_insufficient_comparison_not_fabricated(self): self.data['history']=self.data['history'][-14:]; self.assertIsNone(self.result()['same_weekday_comparison_forecast'][0]['predicted_value'])
    def test_tampered_total_rejected(self):
        result=self.result(); result['summary']['forecast_total']+=1
        with self.assertRaises(f.InputError): f.validate_result(result)
    def test_tampered_chart_rejected(self):
        result=self.result(); result['traffic_forecast_chart']['series'][0]['points'][0]['predicted_value']+=1
        with self.assertRaises(f.InputError): f.validate_result(result)
    def test_renderer_reports_correct_slot_and_metric(self):
        text=f.render_markdown(self.result()); self.assertIn(self.data['request']['slot']['label'],text); self.assertNotIn('预测全天客流',text)
        page=f.render_html(self.result()); self.assertIn('<svg',page); self.assertIn('<table',page); self.assertNotIn('https://',page)
        header=page.split('<details>')[0]; self.assertIn(self.data['request']['slot']['label'],header); self.assertIn('非真实经营数据',header); self.assertIn('可信度',header)
    def test_html_escapes_business_text(self):
        self.data['scope']['scope_name']='<script>alert(1)</script>'; page=f.render_html(self.result()); self.assertNotIn('<script>',page); self.assertIn('&lt;script&gt;',page)
    def test_duplicate_json_keys_block(self):
        with tempfile.TemporaryDirectory() as temp:
            p=Path(temp)/'duplicate.json'; p.write_text('{"x":1,"x":2}')
            with self.assertRaises(f.InputError): f.load(p)
    def test_user_metric_not_additive(self):
        if f.profile()['channel']!='delivery': self.skipTest('仅外卖包支持用户数')
        self.data['request']['metric']='ordering_users'
        for row in self.data['history']+self.data['backtest_residuals']: row['metric']='ordering_users'
        self.assertIsNone(self.result()['summary']['forecast_total']); self.assertIsNone(self.result()['summary']['partial_total'])
    def test_subplatform_event_affects_aggregate_platform(self):
        self.data['request']['platform']='aggregate-platforms'; self.data['request']['platform_members']=['one','two']
        for row in self.data['history']+self.data['backtest_residuals']: row['platform']='aggregate-platforms'
        for c in self.data['event_source_checks']: c['platform']='aggregate-platforms'
        ev=event(self.data); ev['platforms']=['one']; self.assertEqual(self.primary()['forecast_mode'],'provisional')


if __name__=='__main__':
    unittest.main(verbosity=1)
