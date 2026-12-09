from __future__ import annotations
import copy,importlib.util,math
from datetime import date,datetime,timedelta
from pathlib import Path

def load_cores(channels):
    own=Path(__file__).resolve().parent
    import json
    own_channel=json.loads((own/'profile.json').read_text())['channel']
    paths={own_channel:own/'forecast_tool.py'}
    for ch,name in [('dine_in','堂食'),('delivery','外卖')]:
        paths.setdefault(ch,own.parent.parent/name/'scripts/forecast_tool.py')
    cores={}
    for ch in channels:
        if not paths[ch].is_file():raise ValueError('联合报告需要同级堂食和外卖技能包；单渠道运行请只声明本渠道。')
        spec=importlib.util.spec_from_file_location('baseline_'+ch,paths[ch]);mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);cores[ch]=mod
    return cores

def make_baseline(bundle,cores):
    D=bundle['dataset'];series=bundle['series_bundle'];channels=bundle['channels']
    start=date.fromisoformat(bundle['forecast_start']);end=date.fromisoformat(bundle['forecast_end'])
    if end<start or (end-start).days>30:raise ValueError('报告支持1至31天，起止须有序')
    dates=[(start+timedelta(days=i)).isoformat() for i in range((end-start).days+1)]
    asof=datetime.fromisoformat(bundle['data_as_of']);hist={(x['business_date'],x['start_minute']):x for x in D['half_hour_records']}
    slots=sorted({(x['start_minute'],x['end_minute']) for x in D['half_hour_records']})
    for ds in {x['business_date'] for x in D['half_hour_records']}:
        records=sorted([x for x in D['half_hour_records'] if x['business_date']==ds],key=lambda x:x['start_minute'])
        if any(a['end_minute']>b['start_minute'] for a,b in zip(records,records[1:])):raise ValueError('历史时段重叠，不能汇总')
        dayrows=[x for x in D['daily_reports'] if x['business_date']==ds]
        if len(dayrows)!=1:raise ValueError('每日汇总缺失/重复')
        fields=[]
        if 'dine_in' in channels:fields+=['dine_in_guests','dine_in_orders','dine_in_revenue_cents']
        if 'delivery' in channels:fields+=['delivery_service_guests','delivery_completed_orders','delivery_revenue_cents']
        if any(sum(x[k] for x in records)!=dayrows[0][k] for k in fields):raise ValueError('每日汇总与半小时明细不一致')
    if len(hist)!=len(D['half_hour_records']):raise ValueError('重复历史日期/时段')
    if bundle.get('authorized') is not True:raise ValueError('数据未获使用授权')
    native={};prep={};actual_inputs={}
    for ch in channels:
        metrics=['dine_in_guests'] if ch=='dine_in' else ['completed_orders','delivery_guests']
        for lo,hi in slots:
            if str(lo) not in series[ch]:raise ValueError('缺本渠道时段输入：'+str(lo))
            for metric in metrics:
                inp=copy.deepcopy(series[ch][str(lo)]);r=inp['request']
                r.update(forecast_start_date=dates[0],forecast_end_date=dates[-1],primary_target_date=dates[0],data_as_of=bundle['data_as_of'],reference_end_date=bundle['reference_end_date'],metric=metric)
                status=inp['target_status'];template=bundle.get('reuse_slot_schedule_from_date')
                inp['target_status']={ds:copy.deepcopy(status.get(ds,status.get(template,{'status':'unknown'}))) for ds in dates}
                if metric=='delivery_guests':
                    r['counting_rule']='逐单可核验的实际服务人次；不从订单/餐具换算。'
                    for h in inp['history']:
                        raw=hist[h['business_date'],lo];h['metric']=metric;h['actual_value']=raw['delivery_service_guests'];h.pop('average_order_value',None)
                        if h['actual_value']:h['per_guest_spend']=h['revenue']/h['actual_value']
                for h in inp['history']:
                    key='dine_in_guests' if ch=='dine_in' else 'delivery_service_guests' if metric=='delivery_guests' else 'delivery_completed_orders'
                    raw=hist[h['business_date'],lo]
                    if h['actual_value']!=raw[key]:raise ValueError('dataset与series计数不一致：'+h['business_date']+' '+str(lo))
                    rk='dine_in_revenue_cents' if ch=='dine_in' else 'delivery_revenue_cents'
                    if abs(h.get('revenue',raw[rk]/100)-raw[rk]/100)>0.011:raise ValueError('dataset与series收入不一致')
                c=cores[ch].prepare(inp);res=cores[ch].build_result(inp);cores[ch].validate_result(res)
                native[ch,metric,lo]=res;prep[ch,metric,lo]=c;actual_inputs.setdefault(ch,{})[str(lo)]=inp if metric!='delivery_guests' else actual_inputs[ch].get(str(lo),inp)
    # Calibration must use the same as-of, reference window and source validation as the baseline run.
    bundle['series_bundle']=actual_inputs
    def rnd(v):return math.floor(v+.5)
    def table_count(refs,lo):
        return rnd(sum(hist[x['business_date'],lo]['dine_in_orders']*x['weight'] for x in refs)/sum(x['weight'] for x in refs))
    half=[];daily=[];E={'channels':{ch:{'future_half_hours':[]} for ch in channels}}
    for i,ds in enumerate(dates):
        for lo,hi in slots:
            record={'business_date':ds,'start_minute':lo,'end_minute':hi,'slot_label':f'{lo//60:02d}:{lo%60:02d}–{hi//60:02d}:{hi%60:02d}','native':{},'conditioned_reference':None}
            for ch in channels:
                metric='dine_in_guests' if ch=='dine_in' else 'completed_orders';row=native[ch,metric,lo]['traffic_forecast'][i];record['native'][metric]=row
                refs=row['reference_days'];count=row['predicted_value']
                if ch=='dine_in' and count is None and bundle.get('allow_conditioned_reference') is True:
                    c=prep[ch,metric,lo]
                    cc=sorted([h for h in c['history'].values() if h['event_free'] is True and h['exclusion_reasons']==['capacity_constrained'] and date.fromisoformat(h['business_date']).weekday()==date.fromisoformat(ds).weekday()],key=lambda h:h['business_date'])[-8:]
                    if len(cc)>=2:
                        refs=[{'business_date':h['business_date'],'weight':(date.fromisoformat(h['business_date'])-c['candidate_start']).days+1,'actual_value':h['actual_value'],'capacity_constrained':True} for h in cc]
                        count=rnd(sum(x['actual_value']*x['weight'] for x in refs)/sum(x['weight'] for x in refs));record['conditioned_reference']={'value':count,'reference_days':refs,'model_version':'capacity-conditioned-completed-traffic-v1','strict_value':None}
                if count is None:raise ValueError(f'{ch} {ds} {lo}无有效基线；先交付原工具缺口，不能用系数造基线。')
                if ch=='dine_in':
                    guests=count;orders=table_count(refs,lo) if refs else 0;gk='dine_in_guests';ok='dine_in_orders';rk='dine_in_revenue_cents'
                else:
                    guest_row=native[ch,'delivery_guests',lo]['traffic_forecast'][i];record['native']['delivery_guests']=guest_row;guests=guest_row['predicted_value'];orders=count;gk='delivery_service_guests';ok='delivery_completed_orders';rk='delivery_revenue_cents'
                    if guests is None:raise ValueError('外卖人数缺可核验历史；人数与订单不能替换。')
                price=None;revenue=0.0
                if count:
                    wr=sum(hist[x['business_date'],lo][rk]*x['weight'] for x in refs);wc=sum(hist[x['business_date'],lo][gk if ch=='dine_in' else ok]*x['weight'] for x in refs)
                    if wc<=0:raise ValueError('金额参考缺同口径计数')
                    price=wr/wc/100;revenue=round(count*price,2)
                c=prep[ch,metric,lo]
                ids=[e['event_id'] for e in D['operating_events'] if ch in e['affected_channels'] and datetime.fromisoformat(e['known_at'])<=asof and any(x.get('parent_event_id',x['event_id'])==e['event_id'] and c['applicable'](x,ds) for x in c['events'])]
                E['channels'][ch]['future_half_hours'].append({'date':ds,'slot':lo,'meal':next(x['meal'] for x in D['half_hour_records'] if x['start_minute']==lo),'label':record['slot_label'],'guests':guests,'orders':orders,'baseline_revenue':revenue,'reference_unit_revenue':price,'events':ids})
                record[gk]=guests;record[ok]=orders
            half.append(record)
        daily.append({'business_date':ds})
    target=[copy.deepcopy(e) for e in D['operating_events'] if e['status']!='cancelled' and datetime.fromisoformat(e['known_at'])<=asof and e['start_at'][:10]<=dates[-1] and e['end_at'][:10]>=dates[0]]
    declared_ids={ev.get('parent_event_id',ev['event_id']) for ch in channels for inp in series[ch].values() for ev in inp['operating_events']}
    if any(e['event_id'] not in declared_ids for e in target if set(e['affected_channels'])&set(channels)):raise ValueError('目标事件未同步到原始序列operating_events，不能显示0影响冒充已应用')
    if any(e['event_id'] not in bundle['event_cases'] for e in target if set(e['affected_channels'])&set(channels)):raise ValueError('每个目标事件须绑定case_id；未绑定时不能默认0%。')
    F={'store':D['profile']['store_name'],'source_sha256':bundle['source_sha256'],'forecast_start':dates[0],'forecast_end':dates[-1],'data_as_of':bundle['data_as_of'],'daily':daily,'half_hours':half,'target_events':target,'historical_events':[e for e in D['operating_events'] if e['start_at'][:10]<dates[0]],'native_series_count':len(native)}
    return F,E
