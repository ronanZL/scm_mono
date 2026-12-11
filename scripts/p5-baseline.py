"""Fixed local adapter for repository v3 baselines; stdin/stdout JSON, no network."""
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
def main():
    wrapper = json.load(sys.stdin)
    channel = wrapper['channel']
    folder = {'dine_in': '堂食', 'delivery': '外卖'}[channel]
    path = root / 'docs' / 'pre_design' / folder / 'scripts' / 'forecast_tool.py'
    spec = importlib.util.spec_from_file_location('p5_baseline', path)
    core = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(core)
    data = wrapper['input']
    if data['request']['metric'] != {'dine_in': 'dine_in_guests', 'delivery': 'completed_orders'}[channel]:
        raise ValueError('P5 only accepts dine-in guests or completed delivery orders')
    result = core.build_result(data)
    core.validate_result(result)
    digest = hashlib.sha256(path.read_bytes() + (path.parent/'profile.json').read_bytes()).hexdigest()
    print(json.dumps({'result': result, 'modelDigest': digest}, ensure_ascii=False, allow_nan=False))

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print(json.dumps({'error': str(exc)}, ensure_ascii=False))
        sys.exit(2)
