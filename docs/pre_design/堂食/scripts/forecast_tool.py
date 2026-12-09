#!/usr/bin/env python3
"""Auditable single-series restaurant forecast. Standard library only, Python 3.10+."""
from __future__ import annotations

import argparse
import copy
import html
import json
import math
import re
import subprocess
import sys
from datetime import date, datetime, time, timedelta
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from zoneinfo import ZoneInfo

VERSION = 'channel-baseline-v3'
EVENT_TYPES = ['marketing_product', 'operations_capacity', 'brand_competition',
               'district_access', 'channel_weather_regulatory']
EVENT_LABELS = ['营销会员与产品', '营业与接待能力', '品牌口碑与竞争', '商圈与交通', '渠道天气与监管']
DAY_TYPES = ['normal_weekday', 'friday', 'saturday', 'sunday',
             'statutory_holiday', 'adjusted_workday', 'closed', 'unknown']
SPECIAL = set(DAY_TYPES[4:])
METRICS = {'dine_in_guests': ('堂食实际就餐人次', '人次'),
           'completed_orders': ('外卖完成订单数', '单'),
           'ordering_users': ('外卖下单用户数', '人'),
           'delivery_guests': ('外卖实际服务人次', '人次')}
DIMENSIONS = ['scope_id', 'channel', 'metric', 'platform', 'time_basis', 'slot_id', 'regime_id']
MODES = {'verified': '正式预测', 'provisional': '暂定预测', 'not_forecasted': '暂不预测'}
CONFIDENCE = {'high': '高', 'medium': '中', 'low': '低', 'unavailable': '不可用'}


class InputError(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise InputError(message)


def day(value):
    require(isinstance(value, str) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', value), f'日期须为 YYYY-MM-DD：{value!r}')
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise InputError(str(exc)) from exc


def stamp(value):
    try:
        result = datetime.fromisoformat(value.replace('Z', '+00:00'))
    except (ValueError, AttributeError) as exc:
        raise InputError(f'时间须为含时区的 ISO 时间：{value!r}') from exc
    require(result.utcoffset() is not None, '时间必须包含时区偏移')
    return result


def number(value, label, integer=False, nonnegative=False):
    require(isinstance(value, (int, float)) and not isinstance(value, bool), f'{label} 必须是数值')
    require(math.isfinite(value), f'{label} 必须为有限数值')
    require(not integer or int(value) == value, f'{label} 必须是整数')
    require(not nonnegative or value >= 0, f'{label} 不得为负数')
    return value


def rounded(value):
    return int(Decimal(str(value)).quantize(Decimal('1'), rounding=ROUND_HALF_UP))


def days(start, end):
    return [(start + timedelta(days=i)).isoformat() for i in range((end - start).days + 1)]


def normal_type(d):
    return 'normal_weekday' if d.weekday() < 4 else ['friday', 'saturday', 'sunday'][d.weekday() - 4]


def load(path):
    def reject(value):
        raise InputError(f'JSON 不允许 {value}')
    def unique_pairs(pairs):
        obj = {}
        for key, value in pairs:
            require(key not in obj, f'JSON 对象字段重复：{key}')
            obj[key] = value
        return obj
    return json.loads(Path(path).read_text(encoding='utf-8'), parse_constant=reject, object_pairs_hook=unique_pairs)


def write(value, path=None):
    text = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + '\n'
    if path:
        Path(path).write_text(text, encoding='utf-8')
    else:
        print(text, end='')


def profile():
    return load(Path(__file__).with_name('profile.json'))


def prepare(data):
    require(isinstance(data, dict), '输入顶层必须是对象')
    def finite_tree(value):
        if isinstance(value, float): require(math.isfinite(value), '输入不能含 NaN 或无穷大')
        elif isinstance(value, dict):
            for child in value.values(): finite_tree(child)
        elif isinstance(value, list):
            for child in value: finite_tree(child)
    finite_tree(data)
    for field in ['request', 'scope', 'target_status', 'calendar_overrides']:
        require(isinstance(data.get(field, {}), dict), f'{field} 必须是对象')
    for field in ['history', 'event_source_checks', 'operating_events', 'target_adjustments', 'backtest_residuals']:
        require(isinstance(data.get(field, []), list), f'{field} 必须是列表')
        if field != 'backtest_residuals':
            require(all(isinstance(item, dict) for item in data.get(field, [])), f'{field} 每条必须是对象')
    require(data.get('schema_version') == '3.0', '使用 schema_version 3.0；v2 不可直接改标签使用')
    r = copy.deepcopy(data.get('request', {}))
    s = copy.deepcopy(data.get('scope', {}))
    require(isinstance(data.get('authorized'), bool), '须明确 authorized 为 true 或 false')
    p = profile()
    require(r.get('channel') == p['channel'], '输入渠道不属于本 skill')
    require(r.get('metric') in p['metrics'], '输入指标不属于本 skill')
    require(r.get('platform') and r.get('regime_id'), '须声明平台范围与经营阶段 regime_id')
    members = r.setdefault('platform_members', [r['platform']])
    require(isinstance(members, list) and members and all(isinstance(v, str) and v and v != '*' for v in members) and len(members) == len(set(members)), 'platform_members 须列出真实平台，不能使用通配符')
    allowed_basis = ['arrival_time'] if r['channel'] == 'dine_in' else ['order_time', 'requested_delivery_time', 'completion_time']
    require(r.get('time_basis') in allowed_basis, '时间口径不支持或未声明')
    require(r.get('counting_rule') and r.get('reference_data_source'), '须说明计数规则和数据来源')
    require(s.get('scope_id') and s.get('scope_name'), '缺少范围编号或名称')
    require(s.get('scope_type') in ['store', 'brand'], 'scope_type 必须为 store 或 brand')
    ids = s.get('store_ids', [])
    require(ids and all(isinstance(v, str) and v for v in ids) and len(ids) == len(set(ids)), 'store_ids 必须非空且唯一')
    require(s.get('lifecycle') in ['established', 'new', 'reopened', 'unknown'], '须声明经营阶段状态')
    expected_method = 'single_store' if s['scope_type'] == 'store' else 'aggregate_history'
    require(s.get('aggregation_method') == expected_method, '单次计算仅支持 single_store 或 aggregate_history；逐店求和在外层核对')
    require(s['scope_type'] != 'store' or ids == [s['scope_id']], '单店范围与 store_ids 不一致')
    try:
        zone = ZoneInfo(r.get('timezone', 'Asia/Shanghai'))
    except (KeyError, TypeError) as exc:
        raise InputError('timezone 必须是有效 IANA 时区') from exc
    r['timezone'] = str(zone)
    as_of = stamp(r.get('data_as_of'))
    conversation = day(r.get('conversation_date'))
    require(as_of.astimezone(zone).date() <= conversation, '数据截止不得晚于对话日期')
    start = day(r.setdefault('forecast_start_date', (conversation + timedelta(days=1)).isoformat()))
    end = day(r.setdefault('forecast_end_date', (start + timedelta(days=6)).isoformat()))
    target = day(r.setdefault('primary_target_date', start.isoformat()))
    ref = day(r.get('reference_end_date'))
    complete = day(r.get('data_complete_through'))
    require(start <= target <= end and (end-start).days < 366, '预测范围须有效且不超过366天')
    require(ref <= complete and ref < start, '参考截止须不晚于完整数据截止且早于预测开始')
    require(complete <= as_of.astimezone(zone).date(), '完整数据截止日期不能在数据更新时间之后')
    require(r.get('primary_reference_days', 14) == 14, '主窗口固定为14天')
    lookback = r.get('candidate_lookback_days', 56)
    number(lookback, 'candidate_lookback_days', True, True)
    require(14 <= lookback <= 56, '候选窗口限14至56天')
    r.update(primary_reference_days=14, candidate_lookback_days=lookback)
    require(isinstance(r.get('include_same_weekday_comparison', False), bool), '对照开关必须是布尔值')
    r.setdefault('include_same_weekday_comparison', False)
    slot = r.get('slot', {})
    require(slot.get('slot_id') and slot.get('label'), '时段须包含 slot_id 和中文 label')
    lo, hi = slot.get('start_minute'), slot.get('end_minute')
    number(lo, 'start_minute', True, True); number(hi, 'end_minute', True, True)
    require(0 <= lo < 1440 and lo < hi <= 2880 and hi-lo <= 1440, '时段须为不超过24小时的明确半开区间')
    dims = {k: r[k] for k in DIMENSIONS if k not in ['scope_id', 'slot_id']}
    dims.update(scope_id=s['scope_id'], slot_id=slot['slot_id'])

    def bounds(ds):
        midnight = datetime.combine(day(ds), time(), zone)
        return midnight + timedelta(minutes=lo), midnight + timedelta(minutes=hi)

    require(bounds(ref.isoformat())[1] <= as_of, '参考时段尚未结束，不是完整历史')
    require(bounds(start.isoformat())[0] > as_of, '工具只预测截止时间之后的完整时段')
    overrides = data.get('calendar_overrides', {})
    require(isinstance(overrides, dict), 'calendar_overrides 必须是对象')
    for ds, o in overrides.items():
        day(ds)
        require(o.get('calendar_day_type') in DAY_TYPES and o.get('source'), '日历覆盖须有有效类型和来源')
        require(o['calendar_day_type'] in SPECIAL or o['calendar_day_type'] == normal_type(day(ds)), '普通日历类型必须与实际星期一致')
        require(stamp(o.get('known_at')) <= as_of, '日历覆盖包含截止后信息')
        if o['calendar_day_type'] in ['statutory_holiday', 'adjusted_workday']:
            require(o.get('comparison_group'), '节假日/调休须声明可比组，不能把不同节日混用')

    def dtype(ds):
        return overrides.get(ds, {}).get('calendar_day_type', normal_type(day(ds)))

    def group(ds):
        return overrides.get(ds, {}).get('comparison_group')

    target_status = data.get('target_status', {})
    require(isinstance(target_status, dict), 'target_status 必须是日期映射')
    for ds, item in target_status.items():
        day(ds)
        require(item.get('status') in ['open', 'closed', 'unknown'], '目标营业状态非法')
        if item['status'] != 'unknown':
            require(item.get('source') and stamp(item.get('known_at')) <= as_of, '目标营业状态须有截止前证据')
        require(not (dtype(ds) == 'closed' and item['status'] == 'open'), '日历停业与营业状态冲突')

    events, event_ids = [], set()
    for raw in data.get('operating_events', []):
        ev = copy.deepcopy(raw)
        eid = ev.get('event_id')
        require(isinstance(eid, str) and eid and eid not in event_ids, '事件编号缺失或重复')
        event_ids.add(eid)
        require(ev.get('event_type') in EVENT_TYPES and ev.get('event_name'), '事件类型或名称缺失')
        require(ev.get('status') in ['planned', 'confirmed', 'ongoing', 'completed', 'cancelled'], '事件状态非法')
        require(ev.get('evidence_quality') in ['high', 'medium', 'low'] and ev.get('source'), '事件须有证据来源和质量')
        require(ev.get('causal_group') and ev.get('impact_mechanism') in ['exposure', 'demand', 'accessibility', 'capacity', 'hours', 'channel_shift', 'data_quality', 'mixed'], '须声明事件因果组和影响机制')
        for field in ['scope_ids', 'affected_channels', 'platforms', 'slot_ids']:
            require(isinstance(ev.get(field), list) and ev[field] and all(isinstance(v, str) and v for v in ev[field]), f'事件须用非空字符串列表声明 {field}')
        require(ev.get('expected_direction') in ['increase', 'decrease', 'mixed', 'unknown'], '事件须声明方向或 unknown')
        require(stamp(ev.get('start_at')) < stamp(ev.get('end_at')), '事件结束时间须晚于开始时间；结束不包含在事件内')
        require(stamp(ev.get('known_at')) <= as_of, '事件包含截止后信息')
        events.append(ev)

    def applicable(ev, ds):
        a, b = bounds(ds)
        return (ev['status'] != 'cancelled' and bool(set(ids) & set(ev['scope_ids']))
                and r['channel'] in ev['affected_channels']
                and (bool(set(members) & set(ev['platforms'])) or '*' in ev['platforms'])
                and (slot['slot_id'] in ev['slot_ids'] or '*' in ev['slot_ids'])
                and stamp(ev['start_at']) < b and stamp(ev['end_at']) > a)

    checks, seen = [], set()
    for c in data.get('event_source_checks', []):
        require(c.get('event_type') in EVENT_TYPES and c['event_type'] not in seen, '事件源类型非法或重复')
        seen.add(c['event_type'])
        require(c.get('connection_status') in ['connected', 'unavailable', 'unauthorized', 'failed', 'not_configured'], '事件源连接状态非法')
        require(c.get('check_status') in ['checked', 'partial', 'not_checked'], '事件源检查状态非法')
        if c.get('records_found') is not None:
            number(c['records_found'], 'records_found', True, True)
        if c.get('check_status') in ['checked', 'partial']:
            require(c.get('source') and stamp(c.get('checked_at')) <= as_of, '事件检查须有来源及截止前检查时间')
            require(stamp(c.get('query_start_at')) < stamp(c.get('query_end_at')), '事件查询范围非法')
            for field in ['scope_ids', 'channel', 'platform', 'slot_id']:
                require(c.get(field), f'事件检查须声明 {field}')
            require(isinstance(c['scope_ids'], list) and all(isinstance(v, str) and v for v in c['scope_ids']), '事件检查 scope_ids 必须是门店列表')
        checks.append(copy.deepcopy(c))
    for et in EVENT_TYPES:
        if et not in seen:
            checks.append({'event_type': et, 'connection_status': 'not_configured', 'check_status': 'not_checked', 'records_found': None})
    checks.sort(key=lambda c: EVENT_TYPES.index(c['event_type']))

    def check_matches(c, ev):
        return (ev['event_type'] == c['event_type'] and bool(set(c.get('scope_ids', [])) & set(ev['scope_ids']))
                and c.get('channel') in ev['affected_channels']
                and (bool(set(members if c.get('platform') == r['platform'] else [c.get('platform')]) & set(ev['platforms'])) or '*' in ev['platforms'])
                and (c.get('slot_id') in ev['slot_ids'] or '*' in ev['slot_ids'])
                and stamp(ev['start_at']) < stamp(c['query_end_at']) and stamp(ev['end_at']) > stamp(c['query_start_at']))

    for c in checks:
        if c.get('check_status') in ['checked', 'partial']:
            count = sum(check_matches(c, ev) for ev in events)
            require(c.get('records_found') is None or c['records_found'] >= count, '事件源记录数小于已提供的对应事件数')
            c['unresolved_records'] = None if c.get('records_found') is None else c['records_found'] - count

    def covered(ds):
        a, b = bounds(ds)
        return all(c.get('connection_status') == 'connected' and c.get('check_status') == 'checked'
                   and set(ids).issubset(set(c.get('scope_ids', [])))
                   and c.get('channel') == r['channel'] and c.get('platform') == r['platform']
                   and c.get('slot_id') == slot['slot_id'] and c.get('unresolved_records') == 0
                   and stamp(c['query_start_at']) <= a and stamp(c['query_end_at']) >= b for c in checks)

    issues, history = [], {}
    def issue(code, ds, message):
        issues.append({'code': code, 'business_date': ds, 'message': message})
    for raw in data.get('history', []):
        ds = raw.get('business_date'); day(ds)
        require(ds not in history, f'同一序列日期重复：{ds}')
        require(all(raw.get(k) == v for k, v in dims.items()), f'{ds} 历史的渠道、门店、指标、平台、时段或阶段不匹配')
        require(day(ds) <= ref and stamp(raw.get('observed_at')) <= as_of, '历史包含截止之后数据')
        require(not raw.get('data_complete') or stamp(raw['observed_at']) >= bounds(ds)[1], '完整历史的观察时间不能早于该时段结束')
        require(raw.get('data_source') and raw.get('source_record_id'), '历史须有来源和原记录编号')
        require(isinstance(raw.get('data_complete'), bool) and isinstance(raw.get('count_reliable'), bool), '历史须明确完整性和计数可靠性')
        require(raw.get('business_status') in ['open', 'closed', 'partial', 'unknown'], '历史营业状态非法')
        constrained = raw.get('capacity_constrained')
        require(constrained is None or isinstance(constrained, bool), 'capacity_constrained 只能为 true/false/null')
        ef = raw.get('event_free')
        require(ef is None or isinstance(ef, bool), 'event_free 只能为 true/false/null')
        exclusions = []
        try:
            number(raw.get('actual_value'), 'actual_value', True, True)
        except InputError as exc:
            exclusions.append('invalid_count'); issue('invalid_count', ds, str(exc))
        if not raw['data_complete']: exclusions.append('data_incomplete')
        if not raw['count_reliable']: exclusions.append('count_unreliable')
        if raw['business_status'] != 'open': exclusions.append('not_fully_open')
        if constrained is True: exclusions.append('capacity_constrained')
        if dtype(ds) in ['closed', 'unknown']: exclusions.append('calendar_not_comparable')
        matching_events = [ev for ev in events if applicable(ev, ds)]
        present_events = [ev['event_id'] for ev in matching_events]
        if any(ev['status'] != 'planned' for ev in matching_events): ef = False
        elif matching_events:
            ef = None; exclusions.append('historical_event_not_confirmed')
            issue('historical_event_not_confirmed', ds, '历史日有计划事件但未确认是否发生，暂不作为正常样本')
        if ef is False: exclusions.append('confirmed_event_day')
        if ef is True and not covered(ds):
            ef = None; issue('event_coverage_incomplete', ds, '历史无事件声明缺少完整检查，按未知处理')
        spend_field = 'per_guest_spend' if r['metric'] in ['dine_in_guests', 'delivery_guests'] else 'average_order_value' if r['metric'] == 'completed_orders' else None
        if raw.get('revenue') is not None and spend_field and raw.get(spend_field) is not None:
            number(raw['revenue'], 'revenue', nonnegative=True); number(raw[spend_field], spend_field, nonnegative=True)
            if raw.get('financial_scope_aligned') is not True:
                issue('financial_scope_unverified', ds, '财务统计范围未核实，不用收入反推人数/订单')
            elif not exclusions and raw['actual_value'] > 0:
                expected = raw['revenue'] / raw['actual_value']
                if abs(expected - raw[spend_field]) > max(.5, abs(raw[spend_field]) * .01):
                    exclusions.append('metric_conflict'); issue('metric_conflict', ds, '收入、计数与均价在同口径下不一致')
        h = copy.deepcopy(raw)
        h.update(event_free=ef, capacity_constrained=constrained, event_ids=present_events, exclusion_reasons=exclusions, calendar_day_type=dtype(ds), weekday='周'+'一二三四五六日'[day(ds).weekday()])
        history[ds] = h
    fingerprints = {}
    for ds, h in history.items():
        fields = ['orders', 'revenue', 'per_guest_spend']
        if all(isinstance(h.get(k), (int, float)) and not isinstance(h[k], bool) and math.isfinite(h[k]) for k in fields):
            fp = tuple(h[k] for k in fields)
            fingerprints.setdefault(fp, []).append((ds, h.get('actual_value')))
    for rows in fingerprints.values():
        if len(rows) > 1 and len({v for _, v in rows}) > 1:
            for ds, _ in rows: issue('duplicate_financial_fingerprint', ds, '订单、收入、人均相同但人数不同，须复核；不凭此自动删除')

    adjustments, adj_ids, causal_keys, adjusted_event_keys = [], set(), set(), set()
    by_id = {ev['event_id']: ev for ev in events}
    for adj in data.get('target_adjustments', []):
        ds = adj.get('target_date'); require(start <= day(ds) <= end, '调整目标不在预测范围')
        aid = adj.get('adjustment_id'); require(aid and aid not in adj_ids, '调整编号缺失或重复'); adj_ids.add(aid)
        require(all(adj.get(k) == v for k, v in dims.items()), '调整口径与当前序列不一致')
        method = adj.get('method'); require(method in ['rate', 'capacity_cap', 'net_increment'], '调整方法非法')
        number(adj.get('value'), '调整值')
        require(method != 'rate' or adj['value'] > -1, '比例须大于-1；已核实停业使用营业状态')
        require(method != 'capacity_cap' or adj['value'] >= 0, '容量不得为负')
        require(adj.get('evidence_quality') in ['high', 'medium'] and adj.get('source') and adj.get('basis_detail'), '调整须有可复核的高/中质量证据与说明')
        require(stamp(adj.get('known_at')) <= as_of, '调整包含截止后信息')
        evs = adj.get('event_ids', []); require(evs and len(evs) == len(set(evs)), '调整必须关联唯一事件列表')
        require(all(eid in by_id and applicable(by_id[eid], ds) for eid in evs), '调整引用未知、取消或不适用事件')
        require(all(by_id[eid]['evidence_quality'] in ['high', 'medium'] for eid in evs), '相关事件也须具有高/中质量证据')
        group_id = adj.get('causal_group'); require(group_id, '调整须有因果组')
        require(all(by_id[eid]['causal_group'] == group_id for eid in evs), '调整须与事件因果组一致；组合事件先归并同组')
        require((ds, group_id) not in causal_keys, '同一目标的同一因果组不能重复调整')
        causal_keys.add((ds, group_id))
        for eid in evs:
            require((ds, eid) not in adjusted_event_keys, '同一事件不能重复调整'); adjusted_event_keys.add((ds, eid))
        basis = adj.get('basis')
        require(basis in ['matched_history', 'experiment', 'verified_capacity', 'booking_net_increment'], '不能把单次事后观测直接当预测调整')
        if method == 'rate': require(basis in ['matched_history', 'experiment'], '比例调整须由可比历史汇总或实验形成')
        if basis == 'matched_history': require(number(adj.get('sample_count'), '可比历史样本数', True, True) >= 2, '调整至少需多个可比历史观测')
        if method == 'capacity_cap': require(basis == 'verified_capacity', '容量上限须由当前口径容量证据形成')
        if method == 'net_increment':
            require(basis == 'booking_net_increment', '净增量须由已确认预约/团单净额形成')
            details = adj.get('net_components', {})
            for k in ['confirmed_units', 'fulfillment_probability', 'baseline_included_units', 'displaced_units']:
                number(details.get(k), k, nonnegative=True)
            require(details['fulfillment_probability'] <= 1, '兑现概率不能大于1')
            net = details['confirmed_units'] * details['fulfillment_probability'] - details['baseline_included_units'] - details['displaced_units']
            require(math.isclose(net, adj['value'], abs_tol=1e-9), '净增量须扣除基线已含部分和挤出量')
        adjustments.append(copy.deepcopy(adj))

    return dict(data=data, request=r, scope=s, dims=dims, bounds=bounds, as_of=as_of, start=start, end=end, ref=ref,
                candidate_start=ref-timedelta(days=lookback-1), primary_start=ref-timedelta(days=13),
                dtype=dtype, group=group, target_status=target_status, events=events, checks=checks, applicable=applicable,
                covered=covered, history=history, issues=issues, adjustments=adjustments)


def select(c, ds, comparison=False):
    t = day(ds); typ = c['dtype'](ds)
    records = [h for d, h in c['history'].items() if c['candidate_start'] <= day(d) <= c['ref'] and not h['exclusion_reasons']]
    records.sort(key=lambda h: h['business_date'])
    if typ in ['closed', 'unknown']: return [], 'no_comparable_calendar'
    if comparison:
        if typ in SPECIAL: return [], 'comparison_special_day_unsupported'
        exact = [h for h in records if h['event_free'] is True and h['calendar_day_type'] not in SPECIAL and day(h['business_date']).weekday() == t.weekday()]
        return (exact[-4:], 'same_weekday_comparison') if len(exact) >= 4 else ([], 'insufficient_samples')
    if typ in SPECIAL:
        return [h for h in records if h['calendar_day_type'] == typ and c['group'](h['business_date']) == c['group'](ds)][-8:], 'special_calendar_group'
    ordinary = [h for h in records if h['calendar_day_type'] not in SPECIAL]
    exact = [h for h in ordinary if day(h['business_date']).weekday() == t.weekday()]
    if len(exact) >= 4: return exact[-8:], 'same_weekday_extended'
    if t.weekday() == 4: return exact[-8:], 'friday_sparse'
    if len(exact) >= 2: return exact[-8:], 'same_weekday_sparse'
    pool = [h for h in ordinary if (day(h['business_date']).weekday() >= 5 if t.weekday() >= 5 else day(h['business_date']).weekday() <= 3)]
    return pool[-8:], 'weekend_pool' if t.weekday() >= 5 else 'normal_weekday_pool'


def residuals(c, ds, mode):
    accepted, excluded, seen = [], [], set()
    horizon = (day(ds) - c['ref']).days
    for raw in c['data'].get('backtest_residuals', []):
        try:
            require(isinstance(raw, dict), '裸残差没有来源与跨度')
            require(all(raw.get(k) == v for k, v in c['dims'].items()), '残差口径不匹配')
            require(raw.get('model_version') == VERSION and raw.get('forecast_mode') == mode, '残差模型或预测模式不匹配')
            target = day(raw.get('target_date')); reference = day(raw.get('reference_end_date'))
            require(target > reference and (target-reference).days == horizon, '残差预测跨度不匹配')
            require(raw.get('source'), '残差缺来源')
            origin = stamp(raw.get('forecast_issued_at')); observed = stamp(raw.get('actual_observed_at'))
            require(c['bounds'](reference.isoformat())[1] <= origin < c['bounds'](target.isoformat())[0], '回测使用了未来信息')
            require(c['bounds'](target.isoformat())[1] <= observed <= c['as_of'], '回测实际值当时尚不可知')
            a = number(raw.get('actual_value'), '回测实际值', True, True)
            pred = number(raw.get('predicted_value'), '回测预测值', True, True)
            value = number(raw.get('residual'), '残差')
            require(math.isclose(value, a-pred, abs_tol=1e-9), '残差不等于实际减预测')
            key = (target, reference)
            require(key not in seen, '重复残差不能增加样本数')
            seen.add(key); accepted.append(value)
        except (InputError, TypeError, KeyError) as exc:
            excluded.append(str(exc))
    return accepted, excluded


def quantile(values, q):
    values = sorted(values); position = (len(values)-1)*q
    lo, hi = math.floor(position), math.ceil(position)
    return values[lo] + (values[hi]-values[lo])*(position-lo)


def calculate(c, ds, comparison=False):
    r, s = c['request'], c['scope']
    selected, rule = select(c, ds, comparison)
    state = c['target_status'].get(ds, {}).get('status', 'unknown')
    row = dict(c['dims'], business_date=ds, weekday='周'+'一二三四五六日'[day(ds).weekday()],
               calendar_day_type=c['dtype'](ds), forecast_role='primary_target' if ds == r['primary_target_date'] else 'outlook',
               metric_label=METRICS[r['metric']][0], unit=METRICS[r['metric']][1], status='not_forecasted',
               forecast_mode='not_forecasted', confidence='unavailable', predicted_value=None, prediction_low=None,
               prediction_high=None, baseline_raw=None, reference_selection_rule=rule, reference_days=[],
               reasons=[], adjustments_applied=[], residual_count=0, residual_exclusions=[], calculation_trace={})
    if not c['data']['authorized']: row['reasons'] = ['未获得数据使用授权']; return row
    if state == 'closed':
        row.update(status='confirmed_closed', forecast_mode='verified', confidence='high', predicted_value=0, reasons=['已确认该时段停业；0表示无法营业，不表示市场无需求'])
        return row
    if s['lifecycle'] != 'established': row['reasons'] = ['新店、重开或经营状态尚未建立可比历史']; return row
    if state != 'open': row['reasons'] = ['目标营业/接单状态不明']; return row
    if not selected: row['reasons'] = ['同口径有效可比样本不足']; return row
    reference = []
    for i, h in enumerate(selected):
        weight = i+1 if comparison else (day(h['business_date'])-c['candidate_start']).days+1
        reference.append({'business_date': h['business_date'], 'actual_value': h['actual_value'], 'weight': weight,
                          'event_free': h['event_free'], 'source_record_id': h['source_record_id']})
    weighted = sum(h['actual_value']*h['weight'] for h in reference)
    weight_sum = sum(h['weight'] for h in reference); baseline = weighted/weight_sum
    applied = [a for a in c['adjustments'] if a['target_date'] == ds]
    multiplier, increment, cap = 1., 0., None
    for a in applied:
        if a['method'] == 'rate': multiplier *= 1+a['value']
        elif a['method'] == 'net_increment': increment += a['value']
        else: cap = a['value'] if cap is None else min(cap, a['value'])
    uncapped = max(0, baseline*multiplier+increment)
    raw_final = min(uncapped, cap) if cap is not None else uncapped
    predicted = rounded(raw_final)
    # Counts cannot exceed a physical integer capacity after rounding.
    if cap is not None: predicted = min(predicted, math.floor(cap))
    primary_dates = days(c['primary_start'], c['ref'])
    bad_primary = [d for d in primary_dates if d not in c['history'] or c['history'][d]['exclusion_reasons']]
    affected_events = [e for e in c['events'] if c['applicable'](e, ds)]
    applied_ids = {eid for a in applied for eid in a['event_ids']}
    unresolved = [e['event_name'] for e in affected_events if e['event_id'] not in applied_ids]
    reasons = []
    if not c['covered'](ds) or any(h['event_free'] is not True for h in selected): reasons.append('事件检查不完整')
    if any(h['capacity_constrained'] is None for h in selected): reasons.append('历史是否承接受限尚未查清，暂按已完成数量参考')
    if unresolved: reasons.append('已有事件未量化：'+'、'.join(unresolved))
    if bad_primary: reasons.append('14天主窗口存在缺失或排除')
    if rule in ['weekend_pool', 'normal_weekday_pool']: reasons.append('同星期样本不足，借用相近日型')
    if s['scope_type'] == 'brand': reasons.append('仅有品牌汇总历史，无法定位单店异常')
    if any(c['candidate_start'] <= day(i['business_date']) <= c['ref'] for i in c['issues'] if i['code'] in ['metric_conflict', 'duplicate_financial_fingerprint', 'financial_scope_unverified']): reasons.append('数据核验存在待说明问题')
    mode = 'provisional' if reasons else 'verified'
    residual, excluded = residuals(c, ds, mode)
    if comparison: residual, excluded = [], ['同星期对照未单独校准区间']
    low = high = None
    if len(residual) >= 8:
        low = max(0, rounded(predicted+quantile(residual, .1)))
        high = max(low, rounded(predicted+quantile(residual, .9)))
        if cap is not None: low, high = min(low, math.floor(cap)), min(high, math.floor(cap))
    if mode == 'provisional': confidence = 'low'
    else:
        sample_level = 3 if len(reference) >= 4 and rule == 'same_weekday_extended' else 2 if len(reference) >= 2 else 1
        calibration_level = 3 if len(residual) >= 20 else 2 if len(residual) >= 8 else 1
        confidence = {1: 'low', 2: 'medium', 3: 'high'}[min(sample_level, calibration_level)]
        if comparison: confidence = 'medium'
    row.update(status='forecasted', forecast_mode=mode, confidence=confidence, predicted_value=predicted,
               baseline_raw=baseline, prediction_low=low, prediction_high=high, reference_days=reference,
               reasons=reasons or ['参考日和目标事件已完整核验'], adjustments_applied=applied,
               residual_count=len(residual), residual_exclusions=excluded,
               calculation_trace={'candidate_start_date': c['candidate_start'].isoformat(),
                                  'candidate_dates': sorted(d for d in c['history'] if c['candidate_start'] <= day(d) <= c['ref']),
                                  'used_dates': [h['business_date'] for h in reference], 'weights': [h['weight'] for h in reference],
                                  'weighted_sum': weighted, 'weight_sum': weight_sum, 'baseline_raw': baseline,
                                  'rate_multiplier': multiplier, 'net_increment': increment, 'before_capacity_limit': uncapped,
                                  'capacity_cap': cap, 'final_raw': raw_final, 'rounding': 'half_up_then_integer_capacity', 'final_value': predicted})
    return row


def build_result(data):
    c = prepare(data); r = c['request']
    rows = [calculate(c, ds) for ds in days(c['start'], c['end'])]
    comparisons = [calculate(c, ds, True) for ds in days(c['start'], c['end'])] if r['include_same_weekday_comparison'] else []
    calendar = []
    for ds in days(c['primary_start'], c['ref']):
        h = copy.deepcopy(c['history'].get(ds, {}))
        h.update(business_date=ds, weekday='周'+'一二三四五六日'[day(ds).weekday()], calendar_day_type=c['dtype'](ds),
                 calendar_weight=(day(ds)-c['candidate_start']).days+1,
                 included_for_target_dates=[row['business_date'] for row in rows if ds in row['calculation_trace'].get('used_dates', [])])
        if ds not in c['history']:
            h.update(actual_value=None, data_complete=False, count_reliable=False, event_free=None, exclusion_reasons=['missing_record'])
        calendar.append(h)
    valid = [row for row in rows if row['predicted_value'] is not None]
    additive = r['metric'] != 'ordering_users'
    changes = [{'from_date': a['business_date'], 'to_date': b['business_date'], 'difference': b['predicted_value']-a['predicted_value']}
               for a, b in zip(rows, rows[1:]) if a['predicted_value'] is not None and b['predicted_value'] is not None]
    def point(row):
        return {k: row[k] for k in ['business_date', 'predicted_value', 'forecast_mode', 'confidence']}
    series = [{'name': '标准预测', 'style': 'solid', 'points': [point(row) for row in rows]}]
    if comparisons: series.append({'name': '同星期对照', 'style': 'dashed', 'points': [point(row) for row in comparisons]})
    summary = {'forecast_total': sum(row['predicted_value'] for row in valid) if additive and len(valid) == len(rows) else None,
               'partial_total': sum(row['predicted_value'] for row in valid) if additive and valid else None,
               'total_note': '仅在全部日期有值时提供完整合计' if additive else '去重用户数不可跨日期直接相加',
               'valid_days': len(valid), 'provisional_days': sum(row['forecast_mode'] == 'provisional' for row in rows),
               'not_forecasted_days': len(rows)-len(valid),
               'highest': point(max(valid, key=lambda row: row['predicted_value'])) if valid else None,
               'lowest': point(min(valid, key=lambda row: row['predicted_value'])) if valid else None,
               'max_adjacent_day_change': max(changes, key=lambda a: abs(a['difference'])) if changes else None}
    return {'schema_version': '3.0', 'model_version': VERSION, 'forecast_request': r, 'scope': c['scope'],
            'input_quality_issues': c['issues'], 'reference_calendar': calendar, 'event_source_checks': c['checks'],
            'operating_events': c['events'], 'traffic_forecast': rows, 'same_weekday_comparison_forecast': comparisons,
            'traffic_forecast_chart': {'series': series, 'unit': METRICS[r['metric']][1]}, 'summary': summary,
            'calculation_input': copy.deepcopy(data)}


def validate_result(result):
    require(isinstance(result, dict) and 'calculation_input' in result, '结果缺少可重算输入')
    expected = build_result(result['calculation_input'])
    require(result == expected, '结果不能从保存输入完整重算；数字、范围、图表或状态被改动')
    return True


def shown(value):
    return '—' if value is None else str(value)


def md(value):
    return shown(value).replace('|', '\\|').replace('\n', ' ')


def render_markdown(result):
    validate_result(result)
    r, s = result['forecast_request'], result['scope']; label, unit = METRICS[r['metric']]
    lines = [f'# {label}预测', '', f"范围：{md(s['scope_name'])}；{md(r['platform'])}；{md(r['slot']['label'])}。",
             f"统计规则：{md(r['counting_rule'])}。单位：{unit}。",
             f"预测日期：{r['forecast_start_date']} 至 {r['forecast_end_date']}；主目标日：{r['primary_target_date']}。",
             f"来源：{md(r['reference_data_source'])}；完整数据截止：{r['data_complete_through']}；数据更新时间：{r['data_as_of']}。", '',
             '| 日期 | 星期 | 预计数量 | 区间 | 状态 | 可信度 | 说明 |', '|---|---|---:|---|---|---|---|']
    for row in result['traffic_forecast']:
        interval = f"{row['prediction_low']}–{row['prediction_high']}" if row['prediction_low'] is not None else '不适用' if row['status'] != 'forecasted' else '区间样本不足'
        state = '已确认停业' if row['status'] == 'confirmed_closed' else MODES[row['forecast_mode']]
        lines.append(f"| {row['business_date']} | {row['weekday']} | {shown(row['predicted_value'])} | {interval} | {state} | {CONFIDENCE[row['confidence']]} | {md('；'.join(row['reasons']))} |")
    summary = result['summary']
    lines += ['', f"完整范围合计：{shown(summary['forecast_total'])} {unit}；已有结果的小计：{shown(summary['partial_total'])} {unit}。{summary['total_note']}。"]
    if summary['highest']:
        lines += [f"最高：{summary['highest']['business_date']}，{summary['highest']['predicted_value']} {unit}；最低：{summary['lowest']['business_date']}，{summary['lowest']['predicted_value']} {unit}。"]
    if summary['max_adjacent_day_change']:
        change = summary['max_adjacent_day_change']; lines += [f"最大相邻日变化：{change['from_date']} 至 {change['to_date']}，{change['difference']:+d} {unit}。"]
    lines += ['', '## 完整14天参考日历', '', '| 日期 | 星期 | 数量 | 数据完整 | 计数可靠 | 事件情况 | 原日历权重 | 排除原因 |', '|---|---|---:|---|---|---|---:|---|']
    for h in result['reference_calendar']:
        event = '已核实无事件' if h.get('event_free') is True else '已确认事件' if h.get('event_free') is False else '未查清'
        lines.append(f"| {h['business_date']} | {h['weekday']} | {shown(h['actual_value'])} | {h['data_complete']} | {h['count_reliable']} | {event} | {h['calendar_weight']} | {md('、'.join(h['exclusion_reasons']))} |")
    lines += ['', '## 事件检查与证据', '']
    for c in result['event_source_checks']:
        complete = c['connection_status'] == 'connected' and c['check_status'] == 'checked'
        state = '检查范围内未发现记录' if complete and c.get('records_found') == 0 else f"有{c['records_found']}条记录" if c.get('records_found') else '来源未查清'
        if c.get('unresolved_records'): state += '，部分记录尚未说明内容'
        lines += [f"- {EVENT_LABELS[EVENT_TYPES.index(c['event_type'])]}：{state}；来源 {md(c.get('source'))}；检查时间 {shown(c.get('checked_at'))}；范围 {shown(c.get('query_start_at'))} 至 {shown(c.get('query_end_at'))}。"]
    for e in result['operating_events']:
        lines += [f"- 已记录：{md(e['event_name'])}（{md(e['status'])}）；{md(e['start_at'])} 至 {md(e['end_at'])}；来源 {md(e['source'])}。"]
    lines += ['', '## 计算轨迹', '', '| 日期 | 参考日及权重 | 加权和/权重和 | 未舍入基础值 | 调整 | 最终值 |', '|---|---|---|---:|---|---:|']
    for row in result['traffic_forecast']:
        tr = row['calculation_trace']
        refs = '；'.join(f"{h['business_date']}×{h['weight']}" for h in row['reference_days'])
        ads = '；'.join(f"{a['method']}={a['value']}，依据：{a['basis_detail']}" for a in row['adjustments_applied']) or '未应用量化调整'
        lines += [f"| {row['business_date']} | {md(refs)} | {shown(tr.get('weighted_sum'))}/{shown(tr.get('weight_sum'))} | {shown(row['baseline_raw'])} | {md(ads)} | {shown(row['predicted_value'])} |"]
    if result['same_weekday_comparison_forecast']:
        lines += ['', '## 同星期对照', '', '| 日期 | 对照结果 | 样本数 | 与标准差值 | 状态 |', '|---|---:|---:|---:|---|']
        for standard, comparison in zip(result['traffic_forecast'], result['same_weekday_comparison_forecast']):
            a, b = standard['predicted_value'], comparison['predicted_value']
            lines += [f"| {comparison['business_date']} | {shown(b)} | {len(comparison['reference_days'])} | {shown(b-a if a is not None and b is not None else None)} | {MODES[comparison['forecast_mode']]} |"]
    lines += ['', '## 数据问题与后续判断', '']
    lines += [f"- {i['business_date']}：{i['message']}（{i['code']}）。" for i in result['input_quality_issues']] or ['- 未发现已检查字段中的冲突；这不代表未接入资料也已核验。']
    lines += ['- 潜在需求、排队人数、厨房共享负荷与天气情景需要对应证据，工具不会从完成数量自动编造。',
              '- 下单用户数不能跨日、平台或时段直接相加；其他指标也须确认服务范围互不重叠。',
              f'- 计算模型：{VERSION}；输入与结果保留用于营业后回看。', '']
    return '\n'.join(lines)


def render_html(result):
    text = render_markdown(result)
    r=result['forecast_request']; scope=result['scope']; summary=result['summary']
    label, unit=METRICS[r['metric']]
    series = result['traffic_forecast_chart']['series']; count = len(series[0]['points'])
    values = [p['predicted_value'] for s in series for p in s['points'] if p['predicted_value'] is not None]
    width, height = max(900, count*50+120), 350
    ymax = max([10]+values)*1.15
    def x(i): return 60+(width-100)*i/max(1, count-1)
    def y(v): return 285-240*v/ymax
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" role="img" aria-label="预测趋势，空值处断开">', '<rect width="100%" height="100%" fill="white"/>']
    for tick in range(6):
        v=ymax*tick/5; pos=y(v)
        svg += [f'<line x1="60" y1="{pos}" x2="{width-40}" y2="{pos}" stroke="#e2e8f0"/><text x="48" y="{pos+4}" text-anchor="end" font-size="12">{v:.0f}</text>']
    for si, s in enumerate(series):
        color = '#2563eb' if si == 0 else '#b45309'; segments, segment = [], []
        for i, p in enumerate(s['points']):
            v=p['predicted_value']
            if v is None:
                if segment: segments.append(segment); segment=[]
            else:
                segment.append(f'{x(i):.1f},{y(v):.1f}')
                svg += [f'<circle cx="{x(i)}" cy="{y(v)}" r="4" fill="{color}"><title>{html.escape(s["name"])} {p["business_date"]}：{v}</title></circle>']
                if si == 0: svg += [f'<text x="{x(i)}" y="{y(v)-10}" text-anchor="middle" font-size="12">{v}</text>']
            if si == 0: svg += [f'<text x="{x(i)}" y="310" text-anchor="middle" font-size="12">{p["business_date"][5:]}</text>']
        if segment: segments.append(segment)
        for segment in segments:
            if len(segment) >= 2:
                dash = 'stroke-dasharray="8 6"' if si else ''
                svg += [f'<polyline points="{" ".join(segment)}" fill="none" stroke="{color}" stroke-width="2.5" {dash}/>']
    svg += ['</svg>']
    table = '<table><caption>可访问预测明细</caption><thead><tr><th>日期</th><th>数量</th><th>单位</th><th>预测区间</th><th>状态</th><th>可信度</th><th>说明</th></tr></thead><tbody>'
    for row in result['traffic_forecast']:
        interval=f"{row['prediction_low']}–{row['prediction_high']}" if row['prediction_low'] is not None else '区间样本不足' if row['status']=='forecasted' else '不适用'
        cells=[row['business_date'], shown(row['predicted_value']), row['unit'], interval, '已确认停业' if row['status']=='confirmed_closed' else MODES[row['forecast_mode']], CONFIDENCE[row['confidence']], '；'.join(row['reasons'])]
        table += '<tr>'+''.join('<td>'+html.escape(v)+'</td>' for v in cells)+'</tr>'
    table += '</tbody></table>'
    context=f"{scope['scope_name']}｜{r['platform']}｜{r['slot']['label']}｜单位：{unit}"
    period=f"{r['forecast_start_date']} 至 {r['forecast_end_date']}；数据截止：{r['data_as_of']}"
    totals=f"完整范围合计：{shown(summary['forecast_total'])} {unit}；已有结果小计：{shown(summary['partial_total'])} {unit}。{summary['total_note']}。"
    legend='蓝色为标准预测；棕色虚线为同星期对照。' if len(series)>1 else '蓝色为标准预测。'
    warning='<p class="warning">含暂定或暂不预测结果，请结合逐日说明使用。</p>' if summary['provisional_days'] or summary['not_forecasted_days'] else ''
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>客流预测</title><style>body{font:16px/1.7 system-ui,sans-serif;color:#172033;background:#f1f5f9;margin:0}main{max-width:1100px;margin:auto;padding:24px;background:white}.chart,.table{overflow:auto}.context{font-weight:600}.warning{background:#fff7ed;padding:12px;color:#9a3412}svg{min-width:700px;width:100%}table{border-collapse:collapse;width:100%;font-size:14px}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.7 system-ui,sans-serif}</style><main><h1>'+html.escape(label)+'</h1><p class="context">'+html.escape(context)+'</p><p>'+html.escape(period)+'</p>'+warning+'<p>'+legend+'空值不作为0绘制。</p><div class="chart">'+''.join(svg)+'</div><p>'+html.escape(totals)+'</p><div class="table">'+table+'</div><details><summary>完整报告与计算依据</summary><pre>'+html.escape(text)+'</pre></details></main></html>'


def main():
    parser = argparse.ArgumentParser(description='堂食/外卖同口径单序列预测（由本包 profile 限定渠道）')
    sub = parser.add_subparsers(dest='command', required=True)
    for name in ['validate-input', 'forecast', 'validate-output', 'render']:
        p = sub.add_parser(name); p.add_argument('input')
        if name == 'forecast': p.add_argument('--output')
        if name == 'render': p.add_argument('--markdown'); p.add_argument('--html')
    sub.add_parser('self-test')
    args = parser.parse_args()
    try:
        if args.command == 'self-test':
            return subprocess.call([sys.executable, str(Path(__file__).with_name('self_test.py'))])
        data = load(args.input)
        if args.command == 'validate-input':
            c=prepare(data); write({'status': 'valid_with_issues' if c['issues'] else 'valid', 'issues': c['issues'], 'note': '输入有效不等于必能预测；还需核对目标状态、样本和事件覆盖'})
        elif args.command == 'forecast': write(build_result(data), args.output)
        elif args.command == 'validate-output': validate_result(data); write({'status': 'valid', 'verified': '由保存输入重算全部字段一致'})
        else:
            markdown=render_markdown(data); chart=render_html(data)
            if args.markdown: Path(args.markdown).write_text(markdown, encoding='utf-8')
            if args.html: Path(args.html).write_text(chart, encoding='utf-8')
            if not args.markdown and not args.html: print(markdown)
        return 0
    except (InputError, OSError, ValueError, TypeError, KeyError, OverflowError) as exc:
        write({'status': 'blocked', 'error': str(exc)}); return 2


if __name__ == '__main__':
    raise SystemExit(main())
