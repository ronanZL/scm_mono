from __future__ import annotations
import copy,json,math,itertools,html,hashlib
from datetime import date,datetime,timedelta
from baseline_adapter import make_baseline,load_cores


def pool_calibrations(records):
    if len(records)==1:return records[0]
    pair_shapes={tuple(p['slots']) for c in records for p in c['pairs']}
    if len(pair_shapes)>1:raise ValueError('同case历史事件覆盖时段不同，先按同强度/同餐段分组')
    pairs=[p for c in records for p in c['pairs']]
    ids=[(p['date'],tuple(p['slots'])) for p in pairs]
    if len(ids)!=len(set(ids)):raise ValueError('同case重复历史事件日，不能重复扩充样本')
    n=len(pairs);summary={}
    for metric in ['guests','orders','revenue']:
        actual=sum(p['actual'][metric] for p in pairs)/n;normal=sum(p['baseline'][metric] for p in pairs)/n
        summary[metric]={'event_average':actual,'normal_average':normal,'rate':actual/normal-1 if normal else None}
    return {'event_id':'+'.join(c['event_id'] for c in records),'n_event_days':n,'independent_episode_count':sum(c['independent_episode_count'] for c in records),'pairs':pairs,'summary':summary}

def calculate(bundle):
    if bundle.get('report_mode')!='reference_scenario' or bundle.get('allow_reference_assumptions') is not True:
        raise ValueError('参考情景必须显式声明reference_scenario及allow_reference_assumptions=true；正式预测用原forecast_tool。')
    D=bundle['dataset'];SERIES=bundle['series_bundle'];CHANNELS=list(bundle['channels']);CORE=load_cores(CHANNELS)
    if set(CHANNELS)-{'dine_in','delivery'} or not CHANNELS:raise ValueError('渠道非法或为空')
    if set(CHANNELS)-set(SERIES):raise ValueError('缺相应渠道的原始序列输入')
    if bundle['format'] not in bundle['priors']['format_sensitivity']:raise ValueError('业态缺参考配置')
    P=bundle['priors'];TYPES=P['event_types'];SOURCES=P['sources'];FORMATS=P['format_sensitivity']
    CASES=[(x['case_id'],x['event_type'],x['name'],x['subtype'],x['prior_percent'],x['scale'],';'.join(x['source_ids']),x['historical_event_ids']) for x in P['cases']]
    F,E=make_baseline(bundle,CORE);SERIES=bundle["series_bundle"]
    H={(x['business_date'],x['start_minute']):x for x in D['half_hour_records']}
    METRICS=['dine_guests','dine_orders','dine_revenue','delivery_guests','delivery_orders','delivery_revenue']
    PREP={};MODELS={};SLOTS=sorted({r['start_minute'] for r in D['half_hour_records'] if any(any(h['business_status']=='open' for h in SERIES[ch][str(r['start_minute'])]['history']) for ch in CHANNELS)});DAYS=[r['business_date'] for r in D['daily_reports']]
    for ch,pkg in [('dine_in','堂食'),('delivery','外卖')]:
     if ch not in CHANNELS:continue
     mod=CORE[ch];MODELS[ch]=mod
     for lo in SLOTS:PREP[ch,lo]=mod.prepare(copy.deepcopy(SERIES[ch][str(lo)]))
    def active(ev,ch,ds,lo):
     c=PREP[ch,lo]
     if not any(h['business_status']=='open' for h in SERIES[ch][str(lo)]['history']):return False
     return any(x.get('parent_event_id',x['event_id'])==ev['event_id'] and c['applicable'](x,ds) for x in c['events'])
    def day_events(ch,ds):return {e['event_id'] for e in F['historical_events'] if ch in e['affected_channels'] and e['status']!='cancelled' and any(active(e,ch,ds,lo) for lo in SLOTS)}
    DE={(ch,ds):day_events(ch,ds) for ch in MODELS for ds in DAYS}
    CAL=[]
    for ev in F['historical_events']:
     if ev['status']=='cancelled':continue
     for ch in ev['affected_channels']:
      if ch not in CHANNELS:continue
      gk,ok,rk=('dine_in_guests','dine_in_orders','dine_in_revenue_cents') if ch=='dine_in' else ('delivery_service_guests','delivery_completed_orders','delivery_revenue_cents')
      pairs=[];excluded=[]
      for ds in DAYS:
       slots=[lo for lo in SLOTS if active(ev,ch,ds,lo)]
       if not slots:continue
       others=DE[ch,ds]-{ev['event_id']}
       if others:excluded.append({'date':ds,'reason':'同渠道整天存在其他事件','other_events':sorted(others)});continue
       controls=[cs for cs in DAYS if date.fromisoformat(cs).weekday()==date.fromisoformat(ds).weekday() and not DE[ch,cs] and all(not PREP[ch,lo]['history'][cs]['exclusion_reasons'] for lo in slots)]
       if len(controls)<2:excluded.append({'date':ds,'reason':'同星期、同完整事件时段、整天无其他事件的正常参考不足2天','control_days':controls});continue
       actual={k:sum(H[ds,lo][sk]/(100 if k=='revenue' else 1) for lo in slots) for k,sk in [('guests',gk),('orders',ok),('revenue',rk)]}
       baseline={k:sum(sum(H[cs,lo][sk]/(100 if k=='revenue' else 1) for lo in slots) for cs in controls)/len(controls) for k,sk in [('guests',gk),('orders',ok),('revenue',rk)]}
       pairs.append({'date':ds,'slots':slots,'control_days':controls,'actual':actual,'baseline':baseline})
      n=len(pairs);summary={}
      for k in ['guests','orders','revenue']:
       a=sum(p['actual'][k] for p in pairs)/n if n else None;b=sum(p['baseline'][k] for p in pairs)/n if n else None
       summary[k]={'event_average':a,'normal_average':b,'rate':a/b-1 if b else None}
      CAL.append({'event_id':ev['event_id'],'name':ev['event_name'],'type':ev['event_type'],'channel':ch,'n_event_days':n,'independent_episode_count':1,'pairs':pairs,'excluded':excluded,'summary':summary})
    # Every rate has explicit status. Histories for other formats do not exist.
    RATES=[]
    for fmt,mult in FORMATS.items():
     for key,typ,name,sub,v,scale,source,hids in CASES:
      prior=[v[0]/100,v[0]/100,v[1]/100,v[2]/100,v[3]/100,v[4]/100]
      # Stability/closure values are structural; other format sensitivities are explicit assumptions.
      if key not in ['closed','system','cancelled']:
       prior=[max(-.9,min(.8,x*(mult['dine'] if i<3 else mult['delivery']))) for i,x in enumerate(prior)]
      if key=='price_up':prior[2]=(1+prior[0])*1.05-1;prior[5]=(1+prior[4])*1.05-1
      if key=='price_down':prior[2]=(1+prior[0])*.95-1;prior[5]=(1+prior[4])*.95-1
      if key=='group':prior[0]=9/80*mult['dine'];prior[1]=3/25*mult['dine'];prior[2]=prior[0]
      hist=[];values=[];weights=[];provenance=[]
      for i,k in enumerate(METRICS):
       ch='dine_in' if i<3 else 'delivery';metric=['guests','orders','revenue'][i%3]
       cc=[c for c in CAL if c['event_id'] in hids and c['channel']==ch and c['summary'][metric]['rate'] is not None]
       c=pool_calibrations(cc) if cc and fmt==bundle['format'] else None
       h=c['summary'][metric]['rate'] if c else None;n=c['n_event_days'] if c else 0
       # Rain anchors are used exactly for planning, not fitted from one isolated rain date.
       weather_ready=c and n>=3 and c.get('independent_episode_count',1)>=2
       alpha=(1 if n>=3 else n/(n+4)) if c and key not in ['group','system'] and (key not in ['light_rain','medium_rain','heavy_limited'] or weather_ready) else 0
       val=prior[i]*(1-alpha)+(h or 0)*alpha
       values.append(val);hist.append(h);weights.append(alpha)
       provenance.append((('可比历史均值（合成）' if D.get('synthetic') else '可比历史均值（门店数据）') if alpha==1 else '历史关联+模型参考' if alpha>0 else '研究机制+测试假设' if source not in ['MODEL','HIST'] else '业务机制测试假设')+(f'；{c["event_id"]}，{n}个有效事件日' if c else ''))
      RATES.append({'format':fmt,'case_id':key,'type':typ,'type_label':TYPES[typ],'name':name,'subtype':sub,'scale':scale,'source_ids':source.split(';'),'historical_event_ids':hids,'prior':dict(zip(METRICS,prior)),'history':dict(zip(METRICS,hist)),'history_weight':dict(zip(METRICS,weights)),'rates':dict(zip(METRICS,values)),'provenance':dict(zip(METRICS,provenance)),
       'dine_range':[max(-1,values[0]-.05),min(1,values[0]+.05)],'delivery_range':[max(-1,values[3]-.05),min(1,values[3]+.05)]})
    LOOKUP={(r['format'],r['case_id']):r for r in RATES}
    FUTURE_MAP=bundle['event_cases']
    EVENT_MODELS=[];HALF=[];DAILY=[]
    for ch in CHANNELS:
     base=E['channels'][ch]['future_half_hours'];models=[]
     for ev in F['target_events']:
      if ch not in ev['affected_channels']:continue
      case=FUTURE_MAP[ev['event_id']]
      if ('_'+case) not in ['_'+x[0] for x in CASES]:raise ValueError('事件没有合法参考情景：'+ev['event_id'])
      r=LOOKUP[bundle['format'],case];pref='dine_' if ch=='dine_in' else 'delivery_';rate={k:r['rates'][pref+k] for k in ['guests','orders','revenue']}
      prov={k:r['provenance'][pref+k] for k in rate};notes=r['scale'];special=None
      if case=='group' and ch=='dine_in':
       pp=[x for x in base if ev['event_id'] in x['events']];bg=sum(x['guests'] for x in pp);bo=sum(x['orders'] for x in pp)
       components=bundle['booking_components'][ev['event_id']]
       if bg<=0 or bo<=0:raise ValueError('预约时段缺可换算的正常人数/桌单基线')
       if not 0<=components['fulfillment_probability']<=1:raise ValueError('预约兑现概率须0至1')
       if any(components[k]<0 for k in ['confirmed_units','baseline_included_units','displaced_units']):raise ValueError('预约净额组件不允许负数')
       net=components['confirmed_units']*components['fulfillment_probability']-components['baseline_included_units']-components['displaced_units'];rate={'guests':net/bg,'orders':components['net_table_orders']/bo,'revenue':(components['net_revenue']/sum(x['baseline_revenue'] for x in pp) if 'net_revenue' in components else net/bg)};special=dict(components,net_guests=net)
       prov={k:'预约净额组件：'+components['basis_note'] for k in rate};notes=f'净增={components["confirmed_units"]}×{components["fulfillment_probability"]}−{components["baseline_included_units"]}−{components["displaced_units"]}={net:g}人；各组件的证据/假设见输入。'
      models.append({'causal_group':ev['causal_group'],'channel':ch,'event_id':ev['event_id'],'name':ev['event_name'],'type':ev['event_type'],'case_id':case,'dates':sorted({x['date'] for x in base if ev['event_id'] in x['events']}),'rates':rate,'provenance':prov,'scale':notes,'special_assumptions':special,'source_ids':r['source_ids'],'weekend_rates':{k:r['prior'][pref+k] for k in rate} if case=='coupon' else None})
     modelmap={m['event_id']:m for m in models}
     for b in base:
      ds=b['date'];lo=b['slot'];entry={'channel':ch,'date':ds,'slot':lo,'label':b['label'],'meal':b['meal'],'event_ids':b['events'],'effects':{},'reference_revenue_price':b['reference_unit_revenue'],'baseline':{'guests':b['guests'],'orders':b['orders'],'revenue':b['baseline_revenue']},'raw':{},'adjusted':{},'capacity_effect':{},'rounding_effect':{},'rates':{}}
      for eid in b['events']:
       m=modelmap[eid];r=m['weekend_rates'] if m['weekend_rates'] and date.fromisoformat(ds).weekday()>=5 else m['rates'];entry['rates'][eid]=r
      groups=[modelmap[eid]['causal_group'] for eid in b['events']]
      if len(groups)!=len(set(groups)):raise ValueError('重叠事件属于同因果组，先定义一个组合情景，不重复相乘：'+','.join(b['events']))
      if any(not math.isfinite(v) or v < -1 for rates in entry['rates'].values() for v in rates.values()):raise ValueError('事件比例须有限且不低于-100%')
      for metric,bv in entry['baseline'].items():
       assert bv is not None
       ids=b['events'];rs={eid:entry['rates'][eid][metric] for eid in ids};n=len(ids);product=math.prod(1+v for v in rs.values());raw=bv*product
       # Shapley allocation makes individual contributions sum to combined effects without counting interaction twice.
       for eid in ids:
        others=[i for i in ids if i!=eid];contrib=0
        for k in range(n):
         for subset in itertools.combinations(others,k):contrib+=math.factorial(k)*math.factorial(n-k-1)/math.factorial(n)*bv*math.prod(1+rs[i] for i in subset)*rs[eid]
        entry['effects'].setdefault(eid,{})[metric]=contrib
       cap=0
       frow=next(x for x in F['half_hours'] if x['business_date']==ds and x['start_minute']==lo)
       if ch=='dine_in' and frow['conditioned_reference'] and raw>bv:
        # Preserve the comparable completed-traffic constraint as an explicit scenario cap, not a seat-to-flow conversion.
        cap=bv-raw;raw=bv
       entry['capacity_effect'][metric]=cap;entry['raw'][metric]=max(0,raw)
       assert abs(bv+sum(x[metric] for x in entry['effects'].values())+cap-entry['raw'][metric])<1e-7
      HALF.append(entry)
     for ds in [x['business_date'] for x in F['daily']]:
      rr=[x for x in HALF if x['channel']==ch and x['date']==ds]
      for metric in ['guests','orders']:
       vals=[x['raw'][metric] for x in rr];target=math.floor(sum(vals)+.5);ints=[math.floor(v) for v in vals]
       for i in sorted(range(len(vals)),key=lambda i:(vals[i]-ints[i],-i),reverse=True)[:target-sum(ints)]:ints[i]+=1
       for x,iv in zip(rr,ints):x['adjusted'][metric]=iv;x['rounding_effect'][metric]=iv-x['raw'][metric]
      for x in rr:x['adjusted']['revenue']=round(x['raw']['revenue'],2);x['rounding_effect']['revenue']=x['adjusted']['revenue']-x['raw']['revenue']
      d={'channel':ch,'date':ds,'weekday':'周'+'一二三四五六日'[date.fromisoformat(ds).weekday()],'event_ids':sorted({e for x in rr for e in x['event_ids']}),'baseline':{},'adjusted':{},'capacity_effect':{},'rounding_effect':{},'effects':{},'meals':[]}
      for k in ['guests','orders','revenue']:
       for kind in ['baseline','adjusted','capacity_effect','rounding_effect']:d[kind][k]=sum(x[kind][k] for x in rr)
       for eid in d['event_ids']:d['effects'].setdefault(eid,{})[k]=sum(x['effects'].get(eid,{}).get(k,0) for x in rr)
       assert abs(d['baseline'][k]+sum(v[k] for v in d['effects'].values())+d['capacity_effect'][k]+d['rounding_effect'][k]-d['adjusted'][k])<1e-7
      for meal in dict.fromkeys(x['meal'] for x in rr):
       pp=[x for x in rr if x['meal']==meal];d['meals'].append({'meal':meal,'baseline':{k:sum(x['baseline'][k] for x in pp) for k in ['guests','orders','revenue']},'adjusted':{k:sum(x['adjusted'][k] for x in pp) for k in ['guests','orders','revenue']}})
      DAILY.append(d)
     EVENT_MODELS+=models
    RESULT={'version':'event-adjusted-reference-v3','schema_version':'report-1.0','report_mode':'reference_scenario','format':bundle['format'],'synthetic':bool(D.get('synthetic',False)),'store':F['store'],'forecast_start':F['forecast_start'],'forecast_end':F['forecast_end'],'data_as_of':F['data_as_of'],'baseline_model':'channel-baseline-v3 + explicitly conditioned weekend slots','source_sha256':F['source_sha256'],'sources':SOURCES,'coefficient_library':RATES,'historical_calibration':CAL,'event_models':EVENT_MODELS,'daily':DAILY,'half_hours':HALF,
     'methods':{'historical':'同渠道同星期、同完整事件时段、正常经营阶段；事件日整天不能有其他同渠道事件。正常控制日整天无事件，事件时段无承接受限且至少2天。各组算术均值：r=(事件平均−正常平均)/正常平均；保留控制日与剔除理由。',
     'selection':'中餐≥3有效事件日使用可比历史均值；1–2日按w=n/(n+4)与参考值混合；天气样本各一次不外推，保持小雨/中雨用户锚点和大雨模型参考。独立事件期数单列，多天一个活动不冒充多次实验。',
     'formats':'火锅/日料/快餐没有本店历史。业态灵敏度为明确测试假设：堂食1.15/1.10/0.70，外卖0.85/0.90/1.10，中餐1.00；结构性停业/系统中断不缩放。',
     'forecast':'按半小时基线×各独立事件因子乘积；同因果组只算一次；团餐依据明确的兑现、已含和挤出假设重算。周末券用模型先验，不复制工作日活动比例。人数/订单按日合计四舍五入并最大余数分配，金额逐半小时到分。',
     'attribution':'单事件反事实＝基线×(1+r)。多个独立事件重叠：总效果用乘积，分项按Shapley分摊交互项，另列承接限制与取整，使所有差额与最终曲线严格对齐。分项是模型贡献，不是观测因果。',
     'capacity':'9/19、9/20 18:30严格基线仍缺无约束样本；条件参考保留。测试情景假设这两段可完成量上限不高于原条件参考，新增事件带来的超出量计入承接限制。其他时段未另编造容量上限。',
     'references':'公开研究原文只支持其披露的指标与市场；引用方向或幅度不等于四业态、双渠道通用实测值。每行标明原值、迁移假设与本店历史权重；范围为敏感性范围，不是置信区间。'}}
    for fmt in FORMATS:assert len([r for r in RATES if r['format']==fmt])==len(CASES)
    for r in RATES:
     for k,v in r['rates'].items():assert math.isfinite(v) and v>=-1
    for c in CAL:
     for p in c['pairs']:
      assert DE[c['channel'],p['date']]=={c['event_id']}
      for cs in p['control_days']:assert not DE[c['channel'],cs] and date.fromisoformat(cs).weekday()==date.fromisoformat(p['date']).weekday()
    assert F['source_sha256']==bundle['source_sha256']
    for ch in CHANNELS:
     for k in ['guests','orders','revenue']:
      assert abs(sum(x['adjusted'][k] for x in HALF if x['channel']==ch)-sum(x['adjusted'][k] for x in DAILY if x['channel']==ch))<1e-7

    RESULT['reference_calendar']=D['daily_reports'][-14:]
    RESULT['reference_event_calendar']={ch:{ds:sorted(DE[ch,ds]) for ds in DAYS[-14:]} for ch in CHANNELS}
    RESULT['scenario_settings']={k:bundle[k] for k in ['format','event_cases','booking_components','allow_conditioned_reference']}
    RESULT['baseline']=F
    RESULT['methods']['formats']='本店业态为'+bundle['format']+'；其他业态的灵敏度为参考库明确配置，不表示存在本店实绩。'
    RESULT['methods']['capacity']='启用承接条件参考需显式允许；保留原标准空缺，条件参考时段的完成量上限沿用本版声明。'
    RESULT['methods']['selection']='本店业态至少3个有效事件日使用匹配均值，1–2日以n/(n+4)收缩到先验；天气需至少3个可比事件日及2个独立事件期才用历史系数，否则使用明确参考。'
    return RESULT
