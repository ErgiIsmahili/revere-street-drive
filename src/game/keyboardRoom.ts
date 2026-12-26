/**
 * Keeps text fields above the on-screen keyboard without the page moving. An iPhone otherwise pushes the whole
 * page up to show the field, unless it thinks the field is in view already, so for the moment of tapping it that
 * is where it is. After that the keyboard tells how tall it is: `root` gets that as --keyboard, and the class
 * "typing" while it is up. Returns a function that ends it.
 */
export function keepInView(root: HTMLElement, inputs: readonly HTMLInputElement[]): () => void {
  const screen = window.visualViewport;
  const sit = (): void => {
    const typing = inputs.some((input) => input === document.activeElement);
    const covered = screen ? Math.max(0, window.innerHeight - screen.height - screen.offsetTop) : 0;
    root.classList.toggle('typing', typing && (covered > 80 || window.matchMedia('(pointer: coarse)').matches));
    root.style.setProperty('--keyboard', `${Math.round(covered)}px`);
    if (window.scrollY !== 0) window.scrollTo(0, 0);
  };
  const tap = (e: TouchEvent): void => {
    const input = e.currentTarget as HTMLInputElement;
    if (document.activeElement === input) return;
    e.preventDefault();
    input.style.transform = 'translateY(-2000px)';
    input.focus({ preventScroll: true });
    requestAnimationFrame(() => (input.style.transform = ''));
  };
  const focus = (e: FocusEvent): void => {
    (e.currentTarget as HTMLInputElement).select();
    sit();
  };
  // A button would take the focus, the keyboard would go, and everything would move away from under the finger before it counts as a tap
  const press = (e: MouseEvent): void => {
    if (root.classList.contains('typing') && (e.target as Element).closest('button')) e.preventDefault();
  };
  root.addEventListener('mousedown', press);
  for (const input of inputs) {
    input.addEventListener('touchend', tap);
    input.addEventListener('focus', focus);
    input.addEventListener('blur', sit);
  }
  screen?.addEventListener('resize', sit);
  screen?.addEventListener('scroll', sit);
  return () => {
    root.removeEventListener('mousedown', press);
    screen?.removeEventListener('resize', sit);
    screen?.removeEventListener('scroll', sit);
  };
}
