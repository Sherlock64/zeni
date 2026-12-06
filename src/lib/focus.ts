export function focusFirstInvalid(container: HTMLElement | null) {
  container?.querySelector<HTMLElement>(':is(input, button, select, textarea)[aria-invalid="true"]')?.focus();
}
