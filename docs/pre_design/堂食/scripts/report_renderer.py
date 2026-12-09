import html,json,math
from datetime import date
esc=lambda v:html.escape(str(v),quote=True)
def num(v,dec=0):return '无可比样本' if v is None else f'{v:,.{dec}f}'
def pct(v):return f'{v:+.1%}'
def change(v,dec=0):return f'{v:+,.{dec}f}'
def cell_delta(v,dec=0):return f'<span class="{"up" if v>=0 else "down"}">{change(v,dec)}</span>'
def table(headers,rows):return '<div class="scroll"><table><thead><tr>'+''.join('<th>'+esc(x)+'</th>' for x in headers)+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+str(v)+'</td>' for v in row)+'</tr>' for row in rows)+'</tbody></table></div>'
def chart(a,b,labels,title,unit,marks=None):
 w,h,l,r,t,bt=1050,380,82,30,66,80;mx=max(1,*a,*b);step=max(1,math.ceil(mx/5)) if unit!='元' else max(100,math.ceil(mx/500)*100);cap=step*5
 X=lambda i:l+(w-l-r)*i/max(1,len(a)-1);Y=lambda v:h-bt-(h-t-bt)*v/cap
 s=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="{esc(title)}"><title>{esc(title)}</title><text x="{l}" y="20" font-size="13" fill="#526578">{unit}</text><line x1="190" y1="17" x2="218" y2="17" stroke="#758394" stroke-width="3" stroke-dasharray="7 5"/><text x="227" y="22" font-size="13" fill="#758394">无事件基线</text><line x1="405" y1="17" x2="435" y2="17" stroke="#248dd0" stroke-width="3"/><text x="445" y="22" font-size="13" fill="#248dd0">事件调整参考预估</text>'
 for i in range(6):
  y=Y(i*step);s+=f'<line x1="{l}" y1="{y}" x2="{w-r}" y2="{y}" stroke="#e6edf3"/><text x="{l-12}" y="{y+4}" text-anchor="end" font-size="12" fill="#6b788a">{num(i*step)}</text>'
 if marks:
  for i,mark in enumerate(marks):
   if mark:s+=f'<text x="{X(i)}" y="47" text-anchor="middle" font-size="12" fill="#986d20">{esc(mark)}</text>'
 for vals,col,dashed in [(b,'#758394',True),(a,'#248dd0',False)]:
  points=' '.join(f'{X(i):.2f},{Y(v):.2f}' for i,v in enumerate(vals))
  s+=f'<polyline points="{points}" fill="none" stroke="{col}" stroke-width="2.8"'+(' stroke-dasharray="7 5"' if dashed else '')+'/>'
  for i,v in enumerate(vals):
   s+=f'<circle cx="{X(i)}" cy="{Y(v)}" r="4" fill="{col}"><title>{esc(labels[i])} {num(v,2 if unit=="元" else 0)}{unit}</title></circle>'
   if len(a)<9:s+=f'<text x="{X(i)}" y="{Y(v)+(22 if dashed else -13)}" text-anchor="middle" font-size="13" fill="{col}">{num(v)}</text>'
 for i,label in enumerate(labels):
  xx=X(i);y=h-bt+26;angle=f' transform="rotate(-35 {xx} {y})"' if len(labels)>10 else ''
  s+=f'<text x="{xx}" y="{y}"{angle} text-anchor="{"end" if angle else "middle"}" font-size="12" fill="#64748b">{esc(label)}</text>'
 return s+'</svg>'
def bars(entries,title,unit):
 w=1000;h=64+len(entries)*47;l=285;center=610;half=255;maxv=max(1,*[abs(v) for _,v in entries]);s=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="{esc(title)}"><title>{esc(title)}</title><line x1="{center}" y1="24" x2="{center}" y2="{h-12}" stroke="#b9c6d1"/><text x="{center}" y="17" text-anchor="middle" font-size="12" fill="#64748b">0 {unit}</text>'
 for i,(label,v) in enumerate(entries):
  y=36+i*47;width=abs(v)/maxv*half;x=center if v>=0 else center-width;color='#168d77' if v>=0 else '#be5166'
  s+=f'<text x="{l-20}" y="{y+20}" text-anchor="end" font-size="13" fill="#45566b">{esc(label)}</text><rect x="{x}" y="{y}" width="{width}" height="27" rx="3" fill="{color}"/><text x="{center+half+14}" y="{y+20}" font-size="13" fill="{color}">{change(v,2 if unit=="元" else 1)}</text>'
 return s+'</svg>'
CSS='''body{margin:0;background:#f3f5f7;color:#223143;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Segoe UI",sans-serif}main{max-width:1160px;margin:24px auto;padding:28px;background:white;border-radius:16px;box-shadow:0 5px 24px #15304a0c}h1{font-size:25px;margin:0 0 10px}h2{font-size:20px;margin:30px 0 16px}h3{font-size:16px}p{line-height:1.7}.sub,.muted{color:#64748b;font-size:13px}.note{background:#fff7e8;border-left:4px solid #e8a440;padding:12px 16px;font-size:13px;line-height:1.8;margin:18px 0}.summary{background:#f6f9fc;padding:16px;border-radius:10px;line-height:1.8}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:20px 0}.card{border:1px solid #e1e8ef;border-radius:11px;padding:16px}.card span{display:block;color:#64748b;font-size:13px}.card strong{display:block;font-size:27px;margin:10px 0}.card small{display:block;color:#627184;font-size:13px;line-height:1.8}.up{color:#087c66;font-weight:650}.down{color:#b3445b;font-weight:650}.chart{border:1px solid #e0e8ef;border-radius:12px;padding:14px;margin:15px 0;overflow-x:auto}.chart svg{display:block;width:100%;min-width:820px}.scroll{overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px;white-space:nowrap}th,td{padding:11px 10px;border-bottom:1px solid #e5eaf0;text-align:right;vertical-align:top}th{color:#566777;background:#f5f8fa;font-weight:600}th:first-child,td:first-child{text-align:left}tr:nth-child(even)td{background:#fafbfd}.toolbar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin:14px 0}select,button{border:1px solid #bccbd8;background:white;color:#30485e;border-radius:7px;padding:8px 12px;font:inherit}.events{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}.event{padding:16px;border:1px solid #dae6ec;border-radius:11px;line-height:1.8}.event .small{font-size:12px;color:#64748b}.tag{display:inline-block;margin:3px 3px 3px 0;padding:2px 7px;border-radius:5px;background:#eef5fa;color:#247aaa;font-size:12px}.timeline table{min-width:1060px;table-layout:fixed;white-space:normal}.timeline td,.timeline th{text-align:left}.timeline .tag{display:block;white-space:normal}.links{display:flex;gap:14px;flex-wrap:wrap;margin:0 0 20px}a{color:#2382bd;text-decoration:none}details{padding:14px;border:1px solid #e0e7ee;border-radius:10px;margin:14px 0}summary{font-weight:600;cursor:pointer}.hist,.sources{font-size:13px}.event-panel[hidden]{display:none}footer{border-top:1px solid #dae3ed;margin-top:30px;padding-top:16px;font-size:12px;line-height:1.8;color:#64748b}.library td:nth-child(3),.library td:last-child{max-width:280px;white-space:normal;text-align:left}@media(max-width:760px){main{margin:0;padding:16px;border-radius:0}.cards,.events{grid-template-columns:1fr}h1{font-size:21px}.card strong{font-size:24px}}
'''
def metrics_cards(b,a,ch):
 return '<div class="cards">'+''.join(f'<div class="card"><span>{(date.fromisoformat(F['forecast_end'])-date.fromisoformat(F['forecast_start'])).days+1}天{label}</span><strong>{num(a[k],2 if k=="revenue" else 0)} {unit}</strong><small>无事件基线 {num(b[k],2 if k=="revenue" else 0)} {unit}</small><small>事件净差额 {cell_delta(a[k]-b[k],2 if k=="revenue" else 0)} {unit}（{pct(a[k]/b[k]-1) if b[k] else '基线为0，不算比例'}）</small></div>' for k,label,unit in [('guests','就餐人次' if ch=='dine_in' else '服务人次','人次'),('orders','完成桌单' if ch=='dine_in' else '完成订单','单'),('revenue','营业额参考','元')])+'</div>'
def history_html(ch):
 rows=[];panels=[]
 for c in [x for x in CAL if x['channel']==ch]:
  sg=c['summary']['guests'];sr=c['summary']['revenue']
  rows.append([esc(c['event_id']+' '+c['name']),c['n_event_days'],num(sg['normal_average'],1),num(sg['event_average'],1),pct(sg['rate']) if sg['rate'] is not None else '无可比样本',num(sr['normal_average'],2),num(sr['event_average'],2),pct(sr['rate']) if sr['rate'] is not None else '无可比样本'])
  points=c['pairs'];pairs=table(['事件日','正常控制日（同星期）','事件客流','正常客流均值','事件营业额/元','正常营业额均值/元'],[[esc(p['date']),esc(', '.join(p['control_days'])),num(p['actual']['guests']),num(p['baseline']['guests'],1),num(p['actual']['revenue'],2),num(p['baseline']['revenue'],2)] for p in points])
  reject=table(['剔除事件日','剔除理由'],[[esc(p['date']),esc(p['reason']+' '+','.join(p.get('other_events',[])))] for p in c['excluded']])
  panels.append(f'<details><summary>{esc(c["event_id"]+" "+c["name"])}：{c["n_event_days"]}个可比事件日，1个独立事件期</summary>{pairs}<p class="muted">剔除记录</p>{reject}</details>')
 return table(['历史事件','有效事件日','正常客流均值','事件客流均值','历史影响率','正常营业额均值','事件营业额均值','历史收入影响率'],rows)+''.join(panels)
def lib_html(fmt='中餐'):
 rows=[]
 for r in [r for r in RATES if r['format']==fmt]:
  rv=r['rates'];rows.append([esc(r['type_label']),esc(r['name']),*[cell_delta(rv[k]*100,1)+'%' for k in METRICS],esc(r['provenance']['dine_guests']+' / '+r['provenance']['delivery_guests'])])
 return table(['类别','标准事件强度','堂食人次','堂食桌单','堂食营业额','外卖人次','外卖完成单','外卖营业额','取值依据'],rows)
def source_html():return ''.join(f'<p><b>{s["id"]} {esc(s["name"])}</b>：{esc(s["facts"])} '+(f'<a href="{esc(s["url"])}" target="_blank" rel="noopener noreferrer">原始来源</a>' if s['url'] else '')+'</p>' for s in SOURCES)
JS='''
const Q=JSON.parse(document.getElementById('event-forecast-data').textContent);
const ch=document.body.dataset.channel;
const dates=Q.daily.filter(x=>x.channel===ch);
function h(v){return String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')}
function n(v,d=0){return Number(v).toLocaleString('zh-CN',{minimumFractionDigits:d,maximumFractionDigits:d})}
function tb(head,rows){return '<div class="scroll"><table><thead><tr>'+head.map(x=>'<th>'+h(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+h(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function line(a,b,labels,unit){const W=1050,H=365,L=80,T=45,B=80,R=25;const mx=Math.max(1,...a,...b),step=Math.max(unit==='元'?100:1,Math.ceil(mx/5/(unit==='元'?100:1))*(unit==='元'?100:1)),cap=step*5;const X=i=>L+(W-L-R)*i/Math.max(1,a.length-1),Y=v=>H-B-(H-T-B)*v/cap;let s=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="所选日期分时事件调整，单位${unit}"><text x="80" y="20" font-size="13" fill="#64748b">${unit}；蓝色事件调整，灰色无事件基线</text>`;for(let i=0;i<=5;i++)s+=`<line x1="${L}" y1="${Y(i*step)}" x2="${W-R}" y2="${Y(i*step)}" stroke="#e6edf3"/><text x="${L-12}" y="${Y(i*step)+4}" text-anchor="end" fill="#64748b" font-size="12">${n(i*step)}</text>`;for(const [v,col,dash] of [[b,'#758394',true],[a,'#248dd0',false]]){s+=`<polyline points="${v.map((x,i)=>X(i)+','+Y(x)).join(' ')}" fill="none" stroke="${col}" stroke-width="2.8" ${dash?'stroke-dasharray="7 5"':''}/>`;v.forEach((x,i)=>s+=`<circle cx="${X(i)}" cy="${Y(x)}" r="3.5" fill="${col}"><title>${h(labels[i])} ${n(x,unit==='元'?2:0)}${unit}</title></circle>`)}labels.forEach((x,i)=>s+=`<text x="${X(i)}" y="${H-B+26}" transform="rotate(-35 ${X(i)} ${H-B+26})" text-anchor="end" font-size="12" fill="#64748b">${h(x)}</text>`);return s+'</svg>'}
const daySel=document.getElementById('day-select'),met=document.getElementById('metric-select');
function drawDay(){const ds=daySel.value,k=met.value,rr=Q.half_hours.filter(x=>x.channel===ch&&x.date===ds);document.getElementById('hour-chart').innerHTML=line(rr.map(x=>x.adjusted[k]),rr.map(x=>x.baseline[k]),rr.map(x=>x.label.split('–')[0]),k==='revenue'?'元':k==='orders'?'单':'人次');document.getElementById('half-table').innerHTML=tb(['时段','基线人次','事件后人次','基线订单','事件后订单','基线营业额/元','事件后营业额/元','经营事件'],rr.map(x=>[x.label,n(x.baseline.guests),n(x.adjusted.guests),n(x.baseline.orders),n(x.adjusted.orders),n(x.baseline.revenue,2),n(x.adjusted.revenue,2),x.event_ids.join(', ')||'无已记录事件']));document.getElementById('day-title').textContent=ds+' 分时段基线与事件调整';}
daySel.addEventListener('change',drawDay);met.addEventListener('change',drawDay);
const evSel=document.getElementById('event-select');function switchEvent(){document.querySelectorAll('.event-panel').forEach(p=>p.hidden=p.dataset.event!==evSel.value);}evSel.addEventListener('change',switchEvent);
const fmtSel=document.getElementById('format-select');function switchFormat(){document.querySelectorAll('[data-format]').forEach(p=>p.hidden=p.dataset.format!==fmtSel.value);}fmtSel.addEventListener('change',switchFormat);
'''

def report(ch):
 name='堂食' if ch=='dine_in' else '外卖';days=[x for x in DAILY if x['channel']==ch];models=[m for m in EVENT_MODELS if m['channel']==ch];base={k:sum(d['baseline'][k] for d in days) for k in ['guests','orders','revenue']};adj={k:sum(d['adjusted'][k] for d in days) for k in base};labels=[d['date'][5:]+' '+d['weekday'] for d in days];marks=[' / '.join(next(m['name'].replace('未来','')[:10] for m in models if m['event_id']==e) for e in d['event_ids']) for d in days]
 timeline=table(labels, [[''.join(f'<span class="tag">{esc(next(m["name"] for m in models if m["event_id"]==eid))}</span>' for eid in d['event_ids']) or '无已记录事件' for d in days]])
 charts=''.join(f'<div class="chart"><b>{name}{label}：无事件基线 vs 事件调整参考</b>{chart([d["adjusted"][k] for d in days],[d["baseline"][k] for d in days],labels,name+label,"元" if k=="revenue" else "人次",marks)}</div>' for k,label in [('guests','客流'),('revenue','营业额')])
 rows=[[esc(d['date'])+' '+d['weekday'],num(d['baseline']['guests']),num(d['adjusted']['guests']),cell_delta(d['adjusted']['guests']-d['baseline']['guests']),num(d['baseline']['orders']),num(d['adjusted']['orders']),num(d['baseline']['revenue'],2),num(d['adjusted']['revenue'],2),cell_delta(d['adjusted']['revenue']-d['baseline']['revenue'],2),esc(', '.join(d['event_ids']) or '无已记录事件')] for d in days]
 daytable=table(['日期','基线人次','事件后人次','人次差额','基线订单','事件后订单','基线营业额/元','事件后营业额/元','营业额差额/元','经营事件'],rows)
 cards=[];effectrows=[];eventpanels=[]
 for m in models:
  eid=m['event_id'];rr=[x for x in HALF if x['channel']==ch and eid in x['event_ids']];bs={k:sum(x['baseline'][k] for x in rr) for k in base};ef={k:sum(x['effects'][eid][k] for x in rr) for k in base}
  rates_text='、'.join(label+' '+pct(m['rates'][k]) for k,label in [('guests','人次'),('orders','订单'),('revenue','营业额')]);weekend='；周末券改用模型参考：'+', '.join(label+' '+pct(m['weekend_rates'][k]) for k,label in [('guests','人次'),('orders','订单'),('revenue','营业额')]) if m['weekend_rates'] else ''
  cards.append(f'<article class="event"><span class="tag">{esc(TYPES[m["type"]])}</span><h3>{esc(eid+" "+m["name"])}</h3><p><b>影响系数：{rates_text}</b>{esc(weekend)}</p><p>本周贡献：{cell_delta(ef["guests"],1)} 人次；{cell_delta(ef["orders"],1)} 单；{cell_delta(ef["revenue"],2)} 元。</p><p class="small">{esc(m["scale"])}<br>来源：{esc(m["provenance"]["guests"])}；收入：{esc(m["provenance"]["revenue"])}。<br>分项按Shapley分摊重叠交互，承接限制/取整另外扣算。</p></article>')
  effectrows.append([esc(eid+' '+m['name']),num(bs['guests']),cell_delta(ef['guests'],1),cell_delta(ef['orders'],1),num(bs['revenue'],2),cell_delta(ef['revenue'],2),esc(m['provenance']['guests'])])
  # Independent what-if holds other events at zero, so the chosen event is visible on its own.
  alone=[]
  for d in days:
   pp=[x for x in rr if x['date']==d['date']];alone.append({k:d['baseline'][k]+sum(x['baseline'][k]*x['rates'][eid][k] for x in pp) for k in base})
  panel=''.join(f'<div class="chart"><b>{esc(eid)} 独立{label}影响：仅开启本事件，其余事件设为无影响</b>{chart([a[k] for a in alone],[d["baseline"][k] for d in days],labels,eid+label,"元" if k=="revenue" else "人次")}</div>' for k,label in [('guests','客流'),('revenue','营业额')])
  eventpanels.append(f'<div class="event-panel" data-event="{eid}" '+('hidden' if m!=models[0] else '')+f'><p class="summary">{esc(m["name"])}：{rates_text}。独立反事实不包含其他事件、承接限制和整数取整；合并结果见上方总曲线。</p>{panel}</div>')
 effectrows+=[['承接条件上限','—',cell_delta(sum(d['capacity_effect']['guests'] for d in days),1),cell_delta(sum(d['capacity_effect']['orders'] for d in days),1),'—',cell_delta(sum(d['capacity_effect']['revenue'] for d in days),2),'维持两个周末18:30承接条件参考上限'],['整数/金额取整','—',cell_delta(sum(d['rounding_effect']['guests'] for d in days),1),cell_delta(sum(d['rounding_effect']['orders'] for d in days),1),'—',cell_delta(sum(d['rounding_effect']['revenue'] for d in days),2),'日合计最大余数分配；金额逐半小时到分']]
 effecttable=table(['事件/限制','覆盖时段基线人次','分摊人次差额','分摊订单差额','覆盖时段基线营业额','分摊营业额差额/元','依据'],effectrows)
 contributions=[(m['event_id']+' '+m['name'].replace('未来',''),sum(d['effects'].get(m['event_id'],{}).get('revenue',0) for d in days)) for m in models]+[('承接条件限制',sum(d['capacity_effect']['revenue'] for d in days)),('取整',sum(d['rounding_effect']['revenue'] for d in days))]
 contributionchart='<div class="chart"><b>本周各事件对营业额的贡献（含重叠交互分摊）</b>'+bars(contributions,name+'营业额事件贡献','元')+'</div>'
 first=[x for x in HALF if x['channel']==ch and x['date']==days[0]['date']]
 halfchart=chart([x['adjusted']['guests'] for x in first],[x['baseline']['guests'] for x in first],[x['label'].split('–')[0] for x in first],name+'分时事件影响','人次')
 halftable=table(['时段','基线人次','事件后人次','基线订单','事件后订单','基线营业额/元','事件后营业额/元','经营事件'],[[esc(x['label']),num(x['baseline']['guests']),num(x['adjusted']['guests']),num(x['baseline']['orders']),num(x['adjusted']['orders']),num(x['baseline']['revenue'],2),num(x['adjusted']['revenue'],2),esc(','.join(x['event_ids']) or '无已记录事件')] for x in first])
 mealtable=table(['日期','餐段','基线人次','事件后人次','基线订单','事件后订单','基线营业额/元','事件后营业额/元'],[[esc(d['date']),m['meal'],num(m['baseline']['guests']),num(m['adjusted']['guests']),num(m['baseline']['orders']),num(m['adjusted']['orders']),num(m['baseline']['revenue'],2),num(m['adjusted']['revenue'],2)] for d in days for m in d['meals']])
 library=''.join(f'<div class="library" data-format="{fmt}" '+('hidden' if fmt!=RESULT['format'] else '')+'>'+lib_html(fmt)+'</div>' for fmt in FORMATS)
 calendar=table(['历史日期','星期','堂食人次','外卖人次','堂食营业额/元','外卖营业额/元','本渠道事件'],[[esc(x['business_date']),x['weekday'],x['dine_in_guests'],x['delivery_service_guests'],num(x['dine_in_revenue_cents']/100,2),num(x['delivery_revenue_cents']/100,2),esc(', '.join(sorted(DE[ch,x['business_date']])) or '无已记录事件')] for x in D['daily_reports'][-14:]])
 payload=json.dumps(RESULT,ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
 return f'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{name}经营事件与客流营业额预测</title><style>{CSS}</style></head><body data-channel="{ch}"><main><nav class="links"><a href="总览.html">两渠道总览</a><a href="堂食预测.html">堂食报告</a><a href="外卖预测.html">外卖报告</a><a href="经营事件影响参考表.csv">独立CSV参考表</a><a href="{name}预测.md">同版Markdown报告</a></nav><h1>未来一周{name}客流与营业额：经营事件调整</h1><div class="sub">{esc(F['forecast_start'])} 至 {esc(F['forecast_end'])} · {esc(F['store'])} · {esc(RESULT['format'])}业态 · 信息截止{esc(F['data_as_of'])}</div><p class="note">{('历史为模拟数据。' if RESULT['synthetic'] else '历史来自已声明门店数据。')}本版按照“同星期、同渠道、相同时段、无其他事件”的历史影响率或明确参考假设，将每个目标事件数值化并应用到曲线。所有营业额和事件后结果属于测试参考预估；来源与假设逐项可查，研究没有提供的系数不会标为行业实测。</p>{metrics_cards(base,adj,ch)}<h2>未来事件时间线</h2><div class="timeline">{timeline}</div>{charts}{daytable}<h2 id="event-impact">每个经营事件影响多少？</h2><div class="events">{''.join(cards)}</div><p class="muted">本渠道没有执行的其他事件不纳入本周曲线；下方参考库仍完整覆盖五类。受影响基线只包含事件覆盖的半小时，不是全天。</p>{effecttable}{contributionchart}<h2>独立事件对照：一次只看一个事件</h2><div class="toolbar"><label for="event-select">经营事件</label><select id="event-select">{''.join(f'<option value="{m["event_id"]}">{esc(m["event_id"]+" "+m["name"])}</option>' for m in models)}</select></div>{''.join(eventpanels)}<h2>午餐与晚餐</h2>{mealtable}<h2 id="day-title">{esc(days[0]['date'])} 分时段基线与事件调整</h2><div class="toolbar"><label for="day-select">日期</label><select id="day-select">{''.join(f'<option value="{d["date"]}">{d["date"]} {d["weekday"]}</option>' for d in days)}</select><label for="metric-select">曲线指标</label><select id="metric-select"><option value="guests">人次</option><option value="orders">订单</option><option value="revenue">营业额</option></select></div><p class="muted">每日报告18个半小时。14:00–15:00、21:00–22:00不接新客/新单；15:00–17:00休市。堂食按到店、外卖按下单时间计；服务人次与完成订单单独预测。</p><div class="chart" id="hour-chart">{halfchart}</div><div id="half-table">{halftable}</div><h2>历史影响率计算与样本剔除</h2><p class="summary">r＝（事件日可比时段平均量−无事件同星期时段平均量）÷无事件平均量。正常组不包含事件组；整天有其他同渠道事件则剔除事件日。一个持续多日活动的独立事件期仍计1个，不能冒充多个实验。天气按输入的统计时长、运力条件和参考依据选择；单次观测不假称多次独立验证。</p><div class="hist">{history_html(ch)}</div><h2>四业态、五类经营事件参考库</h2><div class="toolbar"><label for="format-select">业态</label><select id="format-select">{''.join('<option'+(' selected' if fmt==RESULT['format'] else '')+'>'+esc(fmt)+'</option>' for fmt in FORMATS)}</select><a href="经营事件影响参考表.csv">下载独立CSV表</a></div><p class="muted">参考库{len(FORMATS)}种业态、{len(CASES)}个标准事件情景，共{len(RATES)}行；覆盖common-operating-events的全部23个子类并细分雨量、价格、营业状态。百分比只对列明事件强度及受影响餐段适用，不能无条件搬到全天或所有门店。</p>{library}<h2>参考日历（最近14天）</h2>{calendar}<details><summary>计算、叠加与来源依据</summary>{''.join('<p>'+esc(k)+'：'+esc(v)+'</p>' for k,v in RESULT['methods'].items())}<div class="sources">{source_html()}</div><p><a href="事件调整预测结果.json">下载本版事件调整、样本对照及逐时段数据</a></p></details><footer>模型event-adjusted-reference-v3。原channel-baseline-v3仅提供无事件基线；新增行业迁移与测试假设单独建模。启用承接条件参考的时段保持原标准空缺并另列限制；不把座位数直接当半小时客流。行业敏感性范围不是统计置信区间。合计人次不是去重人数；营业额包含平台补贴并扣部分退款，排除配送费/佣金，不是利润。HTML、Markdown与JSON使用同一份事件调整结果。</footer></main><script id="event-forecast-data" type="application/json">{payload}</script><script>{JS}</script></body></html>'''

def render_all(result,out,channels):
    global RESULT,F,D,DE,CAL,RATES,METRICS,TYPES,FORMATS,CASES,SOURCES,DAILY,HALF,EVENT_MODELS
    RESULT=result;DAILY=result['daily'];HALF=result['half_hours'];EVENT_MODELS=result['event_models'];F=result['baseline'];D={'daily_reports':result['reference_calendar']}
    DE={(ch,ds):set(ids) for ch,records in result['reference_event_calendar'].items() for ds,ids in records.items()}
    CAL=result['historical_calibration'];RATES=result['coefficient_library'];SOURCES=result['sources']
    METRICS=['dine_guests','dine_orders','dine_revenue','delivery_guests','delivery_orders','delivery_revenue']
    TYPES={r['type']:r['type_label'] for r in RATES};FORMATS=list(dict.fromkeys(r['format'] for r in RATES));CASES=list(dict.fromkeys(r['case_id'] for r in RATES))
    out.mkdir(parents=True,exist_ok=True)
    for ch in channels:
        name='堂食' if ch=='dine_in' else '外卖'
        text=report(ch).replace('事件调整预测结果.json','report_result.json')
        # Only publish links to channels generated in this run.
        for other,label in [('dine_in','堂食'),('delivery','外卖')]:
            if other not in channels:text=text.replace('<a href="'+label+'预测.html">'+label+'报告</a>','')
        (out/(name+'预测.html')).write_text(text,encoding='utf-8')
        (out/(name+'预测.md')).write_text(make_markdown(result,ch),encoding='utf-8')
    import csv
    with (out/'经营事件影响参考表.csv').open('w',encoding='utf-8-sig',newline='') as handle:
        writer=csv.writer(handle);writer.writerow(['业态','类别','事件','堂食人次影响率','堂食桌单影响率','堂食收入影响率','外卖人次影响率','外卖完成单影响率','外卖收入影响率','强度条件','来源编号','参考性质'])
        for r in RATES:writer.writerow([r['format'],r['type_label'],r['name'],*[r['rates'][k] for k in METRICS],r['scale'],';'.join(r['source_ids']),r['provenance']['dine_guests']+' / '+r['provenance']['delivery_guests']])
    links=''.join('<li><a href="'+('堂食' if ch=='dine_in' else '外卖')+'预测.html">'+('堂食' if ch=='dine_in' else '外卖')+'报告</a></li>' for ch in channels)
    totals=[]
    for ch in channels:
        rows=[x for x in result['daily'] if x['channel']==ch]
        totals.append([('堂食' if ch=='dine_in' else '外卖'),sum(x['baseline']['guests'] for x in rows),sum(x['adjusted']['guests'] for x in rows),sum(x['adjusted']['orders'] for x in rows),num(sum(x['adjusted']['revenue'] for x in rows),2)])
    overview='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>渠道预测总览</title><style>'+CSS+'</style><main><h1>'+esc(result['store'])+'预测总览</h1><p>'+esc(result['forecast_start'])+'至'+esc(result['forecast_end'])+'；参考情景。</p><ul>'+links+'</ul>'+table(['渠道','基线人次','事件后人次','事件后订单','事件后营业额/元'],totals)+'<p><a href="经营事件影响参考表.csv">独立参考表CSV</a></p></main></html>'
    (out/'总览.html').write_text(overview,encoding='utf-8')

def make_markdown(result,ch):
    name='堂食' if ch=='dine_in' else '外卖';rows=[x for x in result['daily'] if x['channel']==ch]
    def md_table(head,records):
        clean=lambda v:str(v).replace('|',r'\|').replace('\n',' ')
        return '\n'.join(['| '+' | '.join(head)+' |','| '+' | '.join(['---']*len(head))+' |',*['| '+' | '.join(clean(v) for v in row)+' |' for row in records]])
    lines=['# '+name+'客流与营业额事件调整报告','',result['forecast_start']+'至'+result['forecast_end']+'；'+result['store']+'；信息截止'+result['data_as_of'],'','参考情景：历史计算、行业原值及迁移假设分别标注。合成数据不当作真实门店实绩。','',md_table(['日期','基线人次','事件后人次','基线订单','事件后订单','基线营业额/元','事件后营业额/元'],[[x['date'],x['baseline']['guests'],x['adjusted']['guests'],x['baseline']['orders'],x['adjusted']['orders'],num(x['baseline']['revenue'],2),num(x['adjusted']['revenue'],2)] for x in rows]),'','## 目标事件与系数','']
    for m in result['event_models']:
        if m['channel']!=ch:continue
        lines+=['### '+m['event_id']+' '+m['name'],'',', '.join(k+' '+pct(v) for k,v in m['rates'].items()),'',m['scale'],'','依据：'+m['provenance']['guests']+'；营业额：'+m['provenance']['revenue'],'']
    lines+=['## 分时段','']
    for day in rows:
        rr=[x for x in result['half_hours'] if x['channel']==ch and x['date']==day['date']]
        lines+=['### '+day['date'],'',md_table(['时段','基线人次','事件后人次','基线订单','事件后订单','基线营业额/元','事件后营业额/元','事件'],[[x['label'],x['baseline']['guests'],x['adjusted']['guests'],x['baseline']['orders'],x['adjusted']['orders'],num(x['baseline']['revenue'],2),num(x['adjusted']['revenue'],2),','.join(x['event_ids'])] for x in rr]),'']
    lines+=['## 历史匹配与来源','']
    for c in result['historical_calibration']:
        if c['channel']==ch:lines+=['- '+c['event_id']+' '+c['name']+'；有效事件日'+str(c['n_event_days'])+'，独立事件期1；人次影响率'+(pct(c['summary']['guests']['rate']) if c['summary']['guests']['rate'] is not None else '无可比历史')]
    lines+=['','## 方法','']+[k+'：'+v for k,v in result['methods'].items()]+['','## 来源','']
    for s in result['sources']:lines+=['- '+s['id']+' '+s['name']+'：'+s['facts']+(' [原始来源]('+s['url']+')' if s['url'] else '')]
    lines+=['','逐时段参考、事件日剔除、因果组、交互贡献、承接限制和取整见同版report_result.json。']
    return '\n'.join(lines)+'\n'
