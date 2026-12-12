import { getLanguageCapabilities } from './language-capabilities';
import { PROBLEM_LANGUAGES } from './types';
import type { SupportedLanguageInfo } from './types';

/** 서버(C)가 교사 화면에서 미지원 언어·개념 조합을 비활성화하는 데 쓰는 언어별 지원 상태. */
export function getSupportedLanguages(): SupportedLanguageInfo[] {
  return PROBLEM_LANGUAGES.map((language) => getLanguageCapabilities(language));
}
