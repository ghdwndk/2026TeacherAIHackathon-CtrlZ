// Python 예외 정보를 학생용 짧은 한국어 문구로 바꾼다. 원본 메시지·스택·경로는 사용하지 않는다.

import { MAX_CODE_BYTES, MAX_OUTPUT_BYTES } from '../../shared/constants';

const MESSAGES: Record<string, string> = {
  SyntaxError: '문법 오류가 있어요. 괄호, 콜론(:), 들여쓰기를 확인해 보세요.',
  IndentationError: '들여쓰기가 맞지 않아요.',
  TabError: '들여쓰기가 맞지 않아요.',
  ZeroDivisionError: '0으로 나눌 수 없어요.',
  NameError: '정의되지 않은 이름을 사용했어요.',
  UnboundLocalError: '값을 넣기 전에 변수를 사용했어요.',
  TypeError: '값의 종류가 맞지 않거나 함수에 넘긴 값의 개수가 달라요.',
  ValueError: '함수가 받을 수 없는 값이 들어왔어요.',
  IndexError: '목록의 범위를 벗어난 위치를 사용했어요.',
  KeyError: '없는 키를 사용했어요.',
  AttributeError: '없는 기능이나 속성을 사용했어요.',
  OverflowError: '숫자가 너무 커요.',
  RecursionError: '함수가 끝나지 않고 계속 자기 자신을 호출해요.',
  MemoryError: '메모리를 너무 많이 사용했어요.',
  BlockedOperation: '이 수업에서는 사용할 수 없는 기능이에요.',
  ImportError: '이 수업에서는 사용할 수 없는 기능이에요.',
  OutputLimitExceeded: `출력이 너무 길어요. (최대 ${MAX_OUTPUT_BYTES}바이트)`,
  CodeTooLong: `코드가 너무 길어요. (최대 ${MAX_CODE_BYTES}바이트)`,
  Timeout: '실행 시간이 너무 오래 걸려요. 끝나지 않는 반복이 있는지 확인해 보세요.',
  SandboxCrashed: '실행 환경이 비정상적으로 종료됐어요. 메모리를 너무 많이 쓰고 있는지 확인해 보세요.',
  SandboxUnavailable: '지금은 코드를 실행할 수 없어요. 선생님께 알려 주세요.',
  InternalError: '실행 중 문제가 생겼어요. 다시 시도해 보세요.',
};

const SAFE_TYPE_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;

export interface SanitizedError {
  errorType: string;
  errorMessage: string;
}

export function sanitizeError(type: string, line: number | null): SanitizedError {
  const errorType = SAFE_TYPE_NAME.test(type) ? type : 'RuntimeError';
  const base = MESSAGES[errorType] ?? `실행 중 오류가 발생했어요. (${errorType})`;
  const where = typeof line === 'number' && Number.isInteger(line) && line > 0 ? ` (${line}번째 줄)` : '';
  return { errorType, errorMessage: `${base}${where}` };
}
