/**
 * Clones the target printable element into a top-level #print-root container
 * directly under document.body so fixed modals, overflow-hidden wrappers,
 * and backdrop-filter ancestors never clip or blank out browser print output.
 */
export async function printElement(element: HTMLElement | null): Promise<void> {
  if (!element) {
    window.print();
    return;
  }

  const existing = document.getElementById('print-root');
  if (existing) existing.remove();

  const printRoot = document.createElement('div');
  printRoot.id = 'print-root';

  const clone = element.cloneNode(true) as HTMLElement;
  clone.style.margin = '0 auto';
  printRoot.appendChild(clone);
  document.body.appendChild(printRoot);
  document.body.classList.add('is-printing');

  // Wait briefly for any images (e.g. QR code or profile photo) in the clone
  const imgs = Array.from(clone.querySelectorAll('img'));
  await Promise.race([
    Promise.all(
      imgs.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        });
      })
    ),
    new Promise<void>((resolve) => setTimeout(resolve, 1200)),
  ]);

  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    document.body.classList.remove('is-printing');
    printRoot.remove();
  };

  window.addEventListener('afterprint', cleanup, { once: true });

  // Allow one animation frame so styles apply before opening print preview
  requestAnimationFrame(() => {
    window.print();
    // Fallback cleanup in case afterprint does not fire on some environments
    setTimeout(cleanup, 60000);
  });
}
