"""학생 코드 실행 런타임(Pyodide 안에서 실행). 격리의 마지막 방어선이 아니다.

실제 격리는 호스트가 띄우는 별도 Node 프로세스의 권한 제한(--permission)·강제 종료가 담당한다.
여기의 import 허용 목록/빌트인 제한은 실수와 단순 시도를 막는 보조 장치이다.
"""
import ast as _ast
import builtins as _builtins
import json as _json
import math as _math
import sys as _sys
import time as _time

_real_import = _builtins.__import__
_real_compile = _builtins.compile
_real_exec = _builtins.exec

_ALLOWED_IMPORTS = frozenset(['math'])
_REMOVED_BUILTINS = (
    'open', 'exec', 'eval', 'compile', 'input', 'breakpoint', 'help',
    'exit', 'quit', 'copyright', 'credits', 'license',
)
_MAX_SAFE_INT = 2 ** 53 - 1
_MAX_STR_LEN = 200
_MAX_LIST_LEN = 1000


class BlockedOperation(Exception):
    pass


class OutputLimitExceeded(BaseException):
    pass


_CHECK_NAME = '__ctrlz_check'
_LOOP_NAME = '__ctrlz_loop'
_CALL_NAME = '__ctrlz_call'
_RESERVED_PREFIX = '__ctrlz'
_MODULE_OWNER = '<module>'


class _Tally:
    def __init__(self):
        self.count = 0
        self.by_function = {}

    def _hit(self, owner):
        self.count += 1
        self.by_function[owner] = self.by_function.get(owner, 0) + 1

    def snapshot(self):
        return self.count, dict(self.by_function)

    def since(self, snap):
        count, by = snap
        delta = {k: v - by.get(k, 0) for k, v in self.by_function.items() if v - by.get(k, 0) > 0}
        return self.count - count, delta


class _CheckCounter(_Tally):
    """if/elif 조건식이 실제로 평가된 횟수. 조건식 값은 그대로 돌려준다.

    owner는 조건식이 속한 최상위 함수 이름이며, 함수별(agePrice/weekendDiscount) 구분에 쓴다.
    """

    def __call__(self, value, owner=_MODULE_OWNER):
        self._hit(owner)
        return value


class _EventCounter(_Tally):
    """반복문 본문 진입/학생 함수 진입 횟수. 값을 돌려주지 않는다.

    skip은 엔진 하네스가 직접 호출하는 진입 함수 이름이며, 그 첫 진입은 세지 않는다.
    """

    def __init__(self):
        _Tally.__init__(self)
        self.skip = None

    def __call__(self, owner=_MODULE_OWNER):
        if self.skip is not None and self.skip == owner:
            self.skip = None
            return None
        self._hit(owner)
        return None


class _IfTransformer(_ast.NodeTransformer):
    """If(elif 포함) 조건식, 반복문 본문, 함수 본문에 계측 호출을 삽입한다.

    조건식은 __ctrlz_check(test, owner)의 인자로 한 번만 평가되므로 단락 평가·부작용·반환값이 바뀌지 않는다.
    반복문은 본문 첫 문장으로 호출을 넣어 break/continue 이전에 실제로 시작한 반복만 센다(else 절 제외).
    함수는 본문 첫 문장으로 호출을 넣어 실제 진입한 호출만 센다.
    """

    def __init__(self, checks=True, loops=False, calls=False):
        self.owner = _MODULE_OWNER
        self.depth = 0
        self.scope = []
        self.checks = checks
        self.loops = loops
        self.calls = calls

    def _marker(self, name, arg, anchor):
        stmt = _ast.Expr(value=_ast.Call(
            func=_ast.Name(id=name, ctx=_ast.Load()),
            args=[_ast.Constant(value=arg)],
            keywords=[],
        ))
        return _ast.copy_location(stmt, anchor)

    def _scope(self, node):
        previous = self.owner
        if self.depth == 0:
            self.owner = node.name
        self.depth += 1
        self.scope.append(node.name)
        self.generic_visit(node)
        self.scope.pop()
        self.depth -= 1
        self.owner = previous
        if self.calls and isinstance(node, _ast.FunctionDef):
            qualified = '.'.join(self.scope + [node.name])
            node.body.insert(0, self._marker(_CALL_NAME, qualified, node.body[0]))
        return node

    visit_FunctionDef = _scope
    visit_AsyncFunctionDef = _scope
    visit_ClassDef = _scope

    def _loop(self, node):
        self.generic_visit(node)
        if self.loops:
            node.body.insert(0, self._marker(_LOOP_NAME, self.owner, node.body[0]))
        return node

    visit_For = _loop
    visit_AsyncFor = _loop
    visit_While = _loop

    def visit_If(self, node):
        self.generic_visit(node)
        if self.checks:
            node.test = _ast.copy_location(
                _ast.Call(
                    func=_ast.Name(id=_CHECK_NAME, ctx=_ast.Load()),
                    args=[node.test, _ast.Constant(value=self.owner)],
                    keywords=[],
                ),
                node.test,
            )
        return node


def _reserved_use(tree):
    """예약 접두사(__ctrlz)를 식별자나 문자열로 쓰는지 검사한다."""
    for sub in _ast.walk(tree):
        names = []
        if isinstance(sub, _ast.Name):
            names.append(sub.id)
        elif isinstance(sub, _ast.arg):
            names.append(sub.arg)
        elif isinstance(sub, (_ast.FunctionDef, _ast.AsyncFunctionDef, _ast.ClassDef)):
            names.append(sub.name)
        elif isinstance(sub, _ast.Attribute):
            names.append(sub.attr)
        elif isinstance(sub, _ast.keyword) and sub.arg:
            names.append(sub.arg)
        elif isinstance(sub, _ast.alias):
            names.append(sub.asname or sub.name)
        elif isinstance(sub, _ast.ExceptHandler) and sub.name:
            names.append(sub.name)
        elif isinstance(sub, (_ast.Global, _ast.Nonlocal)):
            names.extend(sub.names)
        elif isinstance(sub, _ast.Constant) and isinstance(sub.value, str):
            names.append(sub.value)
        if any(_RESERVED_PREFIX in n for n in names):
            return True
    return False


def _unsupported_syntax(tree):
    """if/elif 문으로 환산할 수 없는 조건 구문(삼항, 컴프리헨션 if, match)이 있는지 검사한다."""
    for sub in _ast.walk(tree):
        if isinstance(sub, _ast.IfExp):
            return True
        if isinstance(sub, _ast.comprehension) and sub.ifs:
            return True
        if hasattr(_ast, 'Match') and isinstance(sub, _ast.Match):
            return True
    return False


_ASYNC_NODES = tuple(getattr(_ast, n) for n in ('AsyncFunctionDef', 'AsyncFor', 'AsyncWith', 'Await') if hasattr(_ast, n))
_COMPREHENSIONS = (_ast.ListComp, _ast.SetComp, _ast.DictComp, _ast.GeneratorExp)
_GENERATORS = (_ast.Yield, _ast.YieldFrom)


def _metric_unsupported(tree, metric):
    """지표별로 정확히 계측할 수 없는 구문이 있으면 사유를 돌려준다(없으면 None)."""
    if metric == 'checks':
        return 'unsupported_syntax' if _unsupported_syntax(tree) else None
    for sub in _ast.walk(tree):
        if isinstance(sub, _ASYNC_NODES):
            return 'unsupported_syntax'
        # 컴프리헨션의 반복은 for/while 문이 아니라 세지 못하므로 과소 계측하지 않도록 측정 불가로 처리한다.
        if metric == 'loops' and isinstance(sub, _COMPREHENSIONS):
            return 'unsupported_syntax'
        # 제너레이터 함수의 본문은 호출 시점이 아니라 지연 실행되어 호출 횟수를 정확히 셀 수 없다.
        if metric == 'calls' and isinstance(sub, _GENERATORS):
            return 'unsupported_syntax'
    return None


def _instrument(source, want):
    """(코드 객체, 계측된 지표 집합, 지표별 불가 사유)를 반환한다. 문법 오류는 그대로 올린다."""
    tree = _ast.parse(source, '<student>', 'exec')
    if _reserved_use(tree):
        return None, set(), {m: 'reserved_identifier' for m in want}
    enabled = set()
    reasons = {}
    for metric in want:
        reason = _metric_unsupported(tree, metric)
        if reason is None:
            enabled.add(metric)
        else:
            reasons[metric] = reason
    if not enabled:
        return None, enabled, reasons
    try:
        tree = _IfTransformer('checks' in enabled, 'loops' in enabled, 'calls' in enabled).visit(tree)
        _ast.fix_missing_locations(tree)
        return _real_compile(tree, '<student>', 'exec'), enabled, reasons
    except Exception:
        return None, set(), {m: 'instrumentation_failed' for m in want}


class _Output:
    def __init__(self, limit):
        self.limit = limit
        self.size = 0
        self.chunks = []
        self.exceeded = False

    def write(self, text):
        if not isinstance(text, str):
            text = str(text)
        data = text.encode('utf-8', 'replace')
        remaining = self.limit - self.size
        if len(data) > remaining:
            if remaining > 0:
                self.chunks.append(data[:remaining].decode('utf-8', 'ignore'))
            self.size = self.limit
            self.exceeded = True
            raise OutputLimitExceeded()
        self.chunks.append(text)
        self.size += len(data)
        return len(text)

    def flush(self):
        pass

    def value(self):
        return ''.join(self.chunks)


class _Discard:
    def write(self, text):
        return len(text) if isinstance(text, str) else 0

    def flush(self):
        pass


def _guarded_import(name, globals=None, locals=None, fromlist=(), level=0):
    if level != 0 or name.split('.')[0] not in _ALLOWED_IMPORTS:
        raise BlockedOperation('blocked import')
    return _real_import(name, globals, locals, fromlist, level)


def _blocked(*_args, **_kwargs):
    raise BlockedOperation('blocked builtin')


def _student_builtins():
    safe = dict(_builtins.__dict__)
    for name in _REMOVED_BUILTINS:
        if name in safe:
            safe[name] = _blocked
    safe['__import__'] = _guarded_import
    return safe


def _describe(exc, phase_line=None):
    line = phase_line
    tb = exc.__traceback__
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == '<student>':
            line = tb.tb_lineno
        tb = tb.tb_next
    name = type(exc).__name__
    if isinstance(exc, SyntaxError):
        line = exc.lineno
    return {'type': name, 'line': line}


def _convert(value):
    kind = type(value)
    if value is None:
        return {'type': 'none', 'value': None}
    if kind is bool:
        return {'type': 'bool', 'value': value}
    if kind is int:
        return {'type': 'int', 'value': value if abs(value) <= _MAX_SAFE_INT else None}
    if kind is float:
        return {'type': 'float', 'value': value if _math.isfinite(value) else None}
    if kind is str:
        return {'type': 'str', 'value': value[:_MAX_STR_LEN]}
    if kind is list and len(value) <= _MAX_LIST_LEN and all(type(item) is int and abs(item) <= _MAX_SAFE_INT for item in value):
        return {'type': 'intArray', 'value': list(value)}
    return {'type': 'other', 'value': None}


def _fresh_namespace(tallies):
    namespace = {'__builtins__': _student_builtins(), '__name__': '__student__'}
    for key, name in _TALLY_NAMES.items():
        if key in tallies:
            namespace[name] = tallies[key]
    return namespace


_TALLY_NAMES = {'checks': _CHECK_NAME, 'loops': _LOOP_NAME, 'calls': _CALL_NAME}


_RESERVED_NAMES = frozenset(['finalPrice'])


def _analyze(source, reserved_names=None):
    """코드를 실행하지 않고 AST로 최상위 구조만 조사한다(함수 결합 검증용)."""
    try:
        tree = _ast.parse(source, '<student>', 'exec')
    except SyntaxError as exc:
        return {'syntaxError': True, 'line': exc.lineno}
    except Exception:
        return {'syntaxError': True, 'line': None}

    items = []
    for node in tree.body:
        if isinstance(node, (_ast.FunctionDef, _ast.AsyncFunctionDef)):
            args = node.args
            has_global = any(isinstance(sub, (_ast.Global, _ast.Nonlocal)) for sub in _ast.walk(node))
            items.append({
                'kind': 'def',
                'name': node.name,
                'params': [a.arg for a in list(args.posonlyargs) + list(args.args)],
                'simple': not (args.vararg or args.kwarg or args.kwonlyargs or args.defaults
                               or args.posonlyargs or isinstance(node, _ast.AsyncFunctionDef)),
                'decorated': bool(node.decorator_list),
                'usesGlobal': has_global,
            })
        elif (isinstance(node, _ast.Expr) and isinstance(node.value, _ast.Constant)
              and isinstance(node.value.value, str)):
            items.append({'kind': 'docstring'})
        elif isinstance(node, _ast.Pass):
            items.append({'kind': 'pass'})
        elif (isinstance(node, _ast.Import) and len(node.names) == 1
              and node.names[0].name == 'math' and node.names[0].asname is None):
            items.append({'kind': 'importMath'})
        else:
            items.append({'kind': 'other'})

    used = set()
    for sub in _ast.walk(tree):
        if isinstance(sub, _ast.Name):
            used.add(sub.id)
        elif isinstance(sub, _ast.arg):
            used.add(sub.arg)
        elif isinstance(sub, (_ast.FunctionDef, _ast.AsyncFunctionDef, _ast.ClassDef)):
            used.add(sub.name)
    reserved = sorted(n for n in used if n in (_RESERVED_NAMES if reserved_names is None else reserved_names) or n.startswith('__ctrlz'))
    return {'syntaxError': False, 'line': None, 'items': items, 'reserved': reserved}


def __ctrlz_run(job_json):
    job = _json.loads(job_json)
    if job.get('analyzeOnly'):
        return _json.dumps({'stdout': '', 'calls': [], 'error': None, 'failedCallIndex': None,
                            'checks': None, 'callChecks': [], 'analysis': _analyze(job['code'], job.get('reservedNames'))})
    out = _Output(int(job['maxOutputBytes']))
    result = {'stdout': '', 'calls': [], 'error': None, 'failedCallIndex': None,
              'checks': None, 'callChecks': [], 'checksReason': None,
              'checksByFunction': None, 'callChecksByFunction': [],
              'loops': None, 'functionCalls': None, 'callTimesMs': []}
    old_out, old_err = _sys.stdout, _sys.stderr
    _sys.stdout, _sys.stderr = out, _Discard()
    try:
        want = [key for key, option in (('checks', 'countChecks'), ('loops', 'countLoops'), ('calls', 'countCalls'))
                if job.get(option)]
        tallies = {}
        reasons = {}
        tampered = []
        namespace = None
        timing = bool(job.get('timeCalls'))

        def _tally_result(key, tally, reason):
            if tally is None:
                return {'total': None, 'byFunction': None, 'perCall': [], 'perCallByFunction': [], 'reason': reason}
            if tampered or (namespace is not None and namespace.get(_TALLY_NAMES[key]) is not tally):
                return {'total': None, 'byFunction': None, 'perCall': [], 'perCallByFunction': [],
                        'reason': 'counter_tampered'}
            return {'total': tally.count, 'byFunction': dict(tally.by_function), 'perCall': [],
                    'perCallByFunction': [], 'reason': None}

        def _record():
            # 학생 코드가 카운터를 덮어썼다면 측정값을 신뢰하지 않는다.
            if want:
                if 'checks' in want:
                    info = _tally_result('checks', tallies.get('checks'), reasons.get('checks'))
                    result['checks'] = info['total']
                    result['checksByFunction'] = info['byFunction']
                    result['checksReason'] = info['reason']
                if 'loops' in want:
                    result['loops'] = _tally_result('loops', tallies.get('loops'), reasons.get('loops'))
                    result['loops'].update(perCall=per['loops'], perCallByFunction=per_by['loops'])
                if 'calls' in want:
                    result['functionCalls'] = _tally_result('calls', tallies.get('calls'), reasons.get('calls'))
                    result['functionCalls'].update(perCall=per['calls'], perCallByFunction=per_by['calls'])
                if tampered:
                    result['callChecks'] = []
                    result['callChecksByFunction'] = []

        per = {'loops': [], 'calls': []}
        per_by = {'loops': [], 'calls': []}

        try:
            if want:
                code_obj, enabled, reasons = _instrument(job['code'], want)
                if code_obj is not None:
                    for key in enabled:
                        tallies[key] = _CheckCounter() if key == 'checks' else _EventCounter()
            if not tallies:
                code_obj = _real_compile(job['code'], '<student>', 'exec')
        except SyntaxError as exc:
            result['error'] = _describe(exc)
            result['error']['type'] = 'SyntaxError'
            return _finish(result, out)

        namespace = _fresh_namespace(tallies)
        progress = globals().get('__ctrlz_progress')
        try:
            _real_exec(code_obj, namespace)
        except BaseException as exc:
            result['error'] = _describe(exc)
            _record()
            return _finish(result, out)

        for index, call in enumerate(job.get('calls') or []):
            try:
                if job.get('isolateCalls') and index > 0:
                    namespace = _fresh_namespace(tallies)
                    _real_exec(code_obj, namespace)
                snaps = {key: tally.snapshot() for key, tally in tallies.items()}
                function = namespace.get(call['functionName'])
                if not callable(function):
                    raise NameError('function not defined')
                if 'calls' in tallies:
                    tallies['calls'].skip = call['functionName']
                started = _time.perf_counter_ns() if timing else 0
                try:
                    value = function(*call['args'])
                finally:
                    if timing:
                        result['callTimesMs'].append((_time.perf_counter_ns() - started) / 1000000.0)
                    if 'calls' in tallies:
                        tallies['calls'].skip = None
                converted = _convert(value)
                result['calls'].append(converted)
                for key, tally in tallies.items():
                    if namespace.get(_TALLY_NAMES[key]) is not tally:
                        tampered.append(True)
                    delta, by = tally.since(snaps[key])
                    if key == 'checks':
                        result['callChecks'].append(delta)
                        result['callChecksByFunction'].append(by)
                    else:
                        per[key].append(delta)
                        per_by[key].append(by)
                if progress is not None:
                    progress(_json.dumps(converted))
            except BaseException as exc:
                result['error'] = _describe(exc)
                result['failedCallIndex'] = index
                break
        _record()
        return _finish(result, out)
    except BaseException as exc:
        result['error'] = {'type': 'InternalError', 'line': None}
        return _finish(result, out)
    finally:
        _sys.stdout, _sys.stderr = old_out, old_err


def _finish(result, out):
    result['stdout'] = out.value()
    if out.exceeded and result['error'] is None:
        result['error'] = {'type': 'OutputLimitExceeded', 'line': None}
    return _json.dumps(result)
