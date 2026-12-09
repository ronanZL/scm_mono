#!/usr/bin/env python3
"""Portable reference-scenario report CLI. Python standard library, 3.10+."""
from __future__ import annotations
import argparse,base64,copy,gzip,hashlib,json,sys
from pathlib import Path
from event_model import calculate
from report_renderer import render_all
MAX_BYTES=40_000_000

def decode_bytes(path):
    raw=Path(path).read_bytes()
    if str(path).endswith('.gz'):raw=gzip.decompress(raw)
    if len(raw)>MAX_BYTES:raise ValueError('输入超过40MB支持上限')
    return raw

def loads(raw):
    def pairs(items):
        obj={}
        for k,v in items:
            if k in obj:raise ValueError('JSON重复键：'+k)
            obj[k]=v
        return obj
    return json.loads(raw,object_pairs_hook=pairs,parse_constant=lambda v:(_ for _ in ()).throw(ValueError('非有限JSON值：'+v)))

def load_request(path):
    path=Path(path).resolve();r=loads(decode_bytes(path))
    if r.get('schema_version')!='report-request-1.0':raise ValueError('报告请求schema错误')
    for k in ['dataset','series_bundle','priors']:
        source=(path.parent/r[k+'_path']).resolve();raw=decode_bytes(source);r[k]=loads(raw)
        if k=='dataset':r['source_sha256']=hashlib.sha256(raw).hexdigest()
        r.pop(k+'_path',None)
    return r

def encode_input(bundle):
    clean=copy.deepcopy(bundle);raw=json.dumps(clean,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
    return {'encoding':'gzip-base64','sha256':hashlib.sha256(raw).hexdigest(),'data':base64.b64encode(gzip.compress(raw,mtime=0)).decode()}

def build(bundle):
    original=copy.deepcopy(bundle);result=calculate(copy.deepcopy(bundle));result['calculation_input']=encode_input(original);return result

def recheck(result):
    packed=result['calculation_input']
    if packed['encoding']!='gzip-base64':raise ValueError('重算输入编码不支持')
    raw=gzip.decompress(base64.b64decode(packed['data'],validate=True))
    if len(raw)>MAX_BYTES or hashlib.sha256(raw).hexdigest()!=packed['sha256']:raise ValueError('重算输入长度/指纹错误')
    expected=build(loads(raw))
    if expected!=result:raise ValueError('输出与原声明输入重算不一致；禁止手改图表JSON。')
    return result

def main():
    p=argparse.ArgumentParser(description='生成堂食/外卖经营事件、人数、订单及营业额参考情景报告')
    sp=p.add_subparsers(dest='cmd',required=True)
    a=sp.add_parser('build');a.add_argument('request');a.add_argument('--output',required=True)
    a=sp.add_parser('validate-output');a.add_argument('result')
    a=sp.add_parser('render');a.add_argument('result');a.add_argument('--output-dir',required=True);a.add_argument('--channel',choices=['dine_in','delivery','all'],default='all')
    args=p.parse_args()
    try:
        if args.cmd=='build':
            result=build(load_request(args.request));out=Path(args.output);out.parent.mkdir(parents=True,exist_ok=True);out.write_text(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8');print('built',out);return
        result=recheck(loads(decode_bytes(args.result)))
        if args.cmd=='validate-output':print('valid: baseline, calibration, event factors, aggregation and re-run match');return
        available=list(dict.fromkeys(x['channel'] for x in result['daily']));channels=available if args.channel=='all' else [args.channel]
        if set(channels)-set(available):raise ValueError('请求渠道不在结果中')
        out=Path(args.output_dir);out.mkdir(parents=True,exist_ok=True);render_all(result,out,channels)
        (out/'report_result.json').write_text(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8');print('rendered',out)
    except (ValueError,KeyError,TypeError,AssertionError,OSError) as exc:print('error:',exc,file=sys.stderr);raise SystemExit(2)

if __name__=='__main__':main()
