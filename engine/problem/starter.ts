// 문제별 시작 코드. 시그니처와 pass만 제공하며 설명 주석·조건문·계산식은 넣지 않는다.

import type { StartMode } from '../../shared/types';
import { START_MODES } from '../../shared/types';
import { findFunctionById, structureErrors, validateSpecStructure } from './structure';
import type { ProblemSpec } from './types';

/**
 * 호출자 계약 위반(알 수 없는 startMode/functionId, integration 역할, 지원하지 않는 언어,
 * 유효하지 않은 명세)은 RangeError. 학생이 작성하는 함수는 first/second 역할뿐이다.
 */
export function getProblemStarterCode(spec: ProblemSpec, functionId: string, startMode: StartMode): string {
  if (!START_MODES.includes(startMode)) {
    throw new RangeError(`Unsupported startMode: ${String(startMode)}`);
  }
  if (structureErrors(validateSpecStructure(spec))) {
    throw new RangeError('Invalid or unsupported problem spec');
  }
  const fn = findFunctionById(spec, functionId);
  if (!fn || fn.role === 'integration') {
    throw new RangeError(`Unsupported functionId for starter code: ${String(functionId)}`);
  }
  if (startMode === 'blank') return '';
  return `def ${fn.functionName}(${fn.parameters.map((p) => p.name).join(', ')}):\n    pass\n`;
}
