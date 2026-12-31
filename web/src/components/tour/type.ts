/** The page's typefaces, by the names a canvas needs. */
export function typeOf(el: Element): { serif: string; sans: string } {
  const css = getComputedStyle(el);
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return { serif: `${read('--font-display', 'Georgia')}, Georgia, serif`, sans: `${read('--font-geist-sans', 'Arial')}, Arial, sans-serif` };
}
