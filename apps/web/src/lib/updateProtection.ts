let activeActions = 0;

export function withUpdateProtection<Args extends unknown[], Result>(
  action: (...args: Args) => Promise<Result>
): (...args: Args) => Promise<Result> {
  return async (...args) => {
    activeActions += 1;
    try {
      return await action(...args);
    } finally {
      activeActions -= 1;
    }
  };
}

export function hasUnfinishedWork(): boolean {
  if (activeActions || document.querySelector('[role="dialog"][aria-modal="true"], [data-pending-update-work]')) {
    return true;
  }

  return Array.from(document.querySelectorAll<HTMLInputElement>('input[data-update-empty]'))
    .some((input) => input.value !== input.dataset.updateEmpty);
}
