"""학생 코드 실행 런타임(Pyodide 안에서 실행). 격리의 마지막 방어선이 아니다.

실제 격리는 호스트가 띄우는 별도 Node 프로세스의 권한 제한(--permission)·강제 종료가 담당한다.
여기의 import 허용 목록/빌트인 제한은 실수와 단순 시도를 막는 보조 장치이다.
"""
import ast as _ast
import builtins as _builtins
import json as _json
import math as _math
import sys as _sys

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


class BlockedOperation(Exception):
    pass


class OutputLimitExceeded(BaseException):
    pass


_CHECK_NAME = '__ctrlz_check'


class _CheckCounter:
    """if/elif 조건식이 실제로 평가된 횟수. 조건식 값은 그대로 돌려준다."""

    def __init__(self):
        self.count = 0

    def __call__(self, value):
        self.count += 1
        return value


class _IfTransformer(_ast.NodeTransformer):
    """모든 If 문(elif 포함)의 test를 __ctrlz_check(test)로 감싼다.

    test는 호출 인자로 한 번만 평가되므로 단락 평가·부작용·반환값이 바뀌지 않는다.
    else는 test가 없고, 실행되지 않은 분기의 test는 평가되지 않아 계산되지 않는다.
    IfExp, while, 컴프리헨션의 if, match-case 가드는 변환하지 않는다.
    """

    def visit_If(self, node):
        self.generic_visit(node)
        node.test = _ast.copy_location(
            _ast.Call(func=_ast.Name(id=_CHECK_NAME, ctx=_ast.Load()), args=[node.test], keywords=[]),
            node.test,
        )
        return node


def _instrument(source):
    """계측된 코드 객체를 반환한다. 계측 불가면 None. 문법 오류는 그대로 올린다."""
    tree = _ast.parse(source, '<student>', 'exec')
    for sub in _ast.walk(tree):
        if (isinstance(sub, _ast.Name) and sub.id == _CHECK_NAME) or (
            isinstance(sub, _ast.arg) and sub.arg == _CHECK_NAME
        ):
            return None
    try:
        tree = _IfTransformer().visit(tree)
        _ast.fix_missing_locations(tree)
        return _real_compile(tree, '<student>', 'exec')
    except Exception:
        return None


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
    return {'type': 'other', 'value': None}


def _fresh_namespace(counter):
    namespace = {'__builtins__': _student_builtins(), '__name__': '__student__'}
    if counter is not None:
        namespace[_CHECK_NAME] = counter
    return namespace


_RESERVED_NAMES = frozenset(['finalPrice'])


def _analyze(source):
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
    reserved = sorted(n for n in used if n in _RESERVED_NAMES or n.startswith('__ctrlz'))
    return {'syntaxError': False, 'line': None, 'items': items, 'reserved': reserved}


def __ctrlz_run(job_json):
    job = _json.loads(job_json)
    if job.get('analyzeOnly'):
        return _json.dumps({'stdout': '', 'calls': [], 'error': None, 'failedCallIndex': None,
                            'checks': None, 'callChecks': [], 'analysis': _analyze(job['code'])})
    out = _Output(int(job['maxOutputBytes']))
    result = {'stdout': '', 'calls': [], 'error': None, 'failedCallIndex': None,
              'checks': None, 'callChecks': []}
    old_out, old_err = _sys.stdout, _sys.stderr
    _sys.stdout, _sys.stderr = out, _Discard()
    try:
        counter = None
        try:
            if job.get('countChecks'):
                code_obj = _instrument(job['code'])
                if code_obj is not None:
                    counter = _CheckCounter()
            if counter is None:
                code_obj = _real_compile(job['code'], '<student>', 'exec')
        except SyntaxError as exc:
            result['error'] = _describe(exc)
            result['error']['type'] = 'SyntaxError'
            return _finish(result, out)

        namespace = _fresh_namespace(counter)
        progress = globals().get('__ctrlz_progress')
        try:
            _real_exec(code_obj, namespace)
        except BaseException as exc:
            result['error'] = _describe(exc)
            result['checks'] = counter.count if counter is not None else None
            return _finish(result, out)

        for index, call in enumerate(job.get('calls') or []):
            before = counter.count if counter is not None else 0
            try:
                if job.get('isolateCalls') and index > 0:
                    namespace = _fresh_namespace(counter)
                    _real_exec(code_obj, namespace)
                function = namespace.get(call['functionName'])
                if not callable(function):
                    raise NameError('function not defined')
                value = function(*call['args'])
                converted = _convert(value)
                result['calls'].append(converted)
                if counter is not None:
                    result['callChecks'].append(counter.count - before)
                if progress is not None:
                    progress(_json.dumps(converted))
            except BaseException as exc:
                result['error'] = _describe(exc)
                result['failedCallIndex'] = index
                break
        result['checks'] = counter.count if counter is not None else None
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
