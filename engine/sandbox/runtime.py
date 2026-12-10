"""학생 코드 실행 런타임(Pyodide 안에서 실행). 격리의 마지막 방어선이 아니다.

실제 격리는 호스트가 띄우는 별도 Node 프로세스의 권한 제한(--permission)·강제 종료가 담당한다.
여기의 import 허용 목록/빌트인 제한은 실수와 단순 시도를 막는 보조 장치이다.
"""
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


def __ctrlz_run(job_json):
    job = _json.loads(job_json)
    out = _Output(int(job['maxOutputBytes']))
    result = {'stdout': '', 'calls': [], 'error': None, 'failedCallIndex': None}
    old_out, old_err = _sys.stdout, _sys.stderr
    _sys.stdout, _sys.stderr = out, _Discard()
    try:
        try:
            code_obj = _real_compile(job['code'], '<student>', 'exec')
        except SyntaxError as exc:
            result['error'] = _describe(exc)
            result['error']['type'] = 'SyntaxError'
            return _finish(result, out)

        namespace = {'__builtins__': _student_builtins(), '__name__': '__student__'}
        try:
            _real_exec(code_obj, namespace)
        except BaseException as exc:
            result['error'] = _describe(exc)
            return _finish(result, out)

        for index, call in enumerate(job.get('calls') or []):
            try:
                function = namespace.get(call['functionName'])
                if not callable(function):
                    raise NameError('function not defined')
                value = function(*call['args'])
                result['calls'].append(_convert(value))
            except BaseException as exc:
                result['error'] = _describe(exc)
                result['failedCallIndex'] = index
                break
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
