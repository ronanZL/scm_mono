export type DebounceFunction<F extends (...args: any[]) => any> = {
  (...args: Parameters<F>): void;
  cancel: () => void;
  flush: () => void;
};

/**
 * 简单防抖函数
 */
export function debounce<F extends (...args: any[]) => any>(
  func: F,
  wait: number
): DebounceFunction<F> {
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: Parameters<F> | null = null;
  let lastThis: any;

  const debounced = function (this: any, ...args: Parameters<F>) {
    lastArgs = args;
    lastThis = this;

    if (timeout) clearTimeout(timeout);

    timeout = setTimeout(() => {
      func.apply(lastThis, lastArgs!);
      lastArgs = lastThis = null;
      timeout = null;
    }, wait);
  } as DebounceFunction<F>;

  // 取消
  debounced.cancel = () => {
    if (timeout) {
      clearTimeout(timeout);
      timeout = null;
    }
    lastArgs = lastThis = null;
  };

  // 立即执行
  debounced.flush = () => {
    if (lastArgs) {
      clearTimeout(timeout!);
      func.apply(lastThis, lastArgs);
      lastArgs = lastThis = null;
      timeout = null;
    }
  };
  return debounced;
}
