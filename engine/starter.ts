import type { EditableFunctionId, StartMode } from '../shared/types';
import { START_MODES } from '../shared/types';

// 뼈대는 함수명·매개변수와 pass만 제공한다(정답 조건문 금지). 빈 코드는 빈 문자열이다.
const SKELETONS: Record<EditableFunctionId, string> = {
  agePrice: 'def agePrice(age):\n    pass\n',
  weekendDiscount: 'def weekendDiscount(price, isWeekend):\n    pass\n',
};

export function getStarterCode(functionId: EditableFunctionId, startMode: StartMode): string {
  if (!START_MODES.includes(startMode)) {
    throw new RangeError(`Unsupported startMode: ${String(startMode)}`);
  }
  if (!Object.hasOwn(SKELETONS, functionId)) {
    throw new RangeError(`Unsupported functionId for starter code: ${String(functionId)}`);
  }
  return startMode === 'blank' ? '' : SKELETONS[functionId];
}
